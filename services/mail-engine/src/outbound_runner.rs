//! Wire DTOs and `RabbitMQ` outbound/ingress/inbound bridges for `mail-engine`.

use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::Result;
use auth_verification::{DmarcDisposition, InboundAuthVerifier};
use delivery_engine::{DeliveryEngine, DeliveryJob, DeliveryPoolKind, DeliveryStateStore};
use dns_resolver::MxResolver;
use futures_lite::StreamExt;
use lapin::options::{
    BasicAckOptions, BasicCancelOptions, BasicConsumeOptions, BasicNackOptions, BasicQosOptions,
};
use lapin::types::FieldTable;
use mailbox_client::MailboxDeliverer;
use message_storage::MessageStore;
use observability::TraceContext;
use queue_engine::{
    consume_queue, publish_confirmed, ConsumeFailure, RabbitMqClient, QUEUE_INBOUND_DELIVERY,
    QUEUE_OUTBOUND_TX,
};
use serde::{Deserialize, Serialize};
use smtp_inbound::processor::{FeedbackStore, InboundProcessor, InboundRouter};
use smtp_inbound::{ListenerRole, MessageSink};
use smtp_protocol::SmtpResponse;
use smtp_session::{ReceivedMessage, SessionContext};
use sqlx::{PgPool, Row};
use tokio::sync::{watch, Mutex, Semaphore};
use tokio::task::JoinSet;
use tokio::time::sleep;
use tracing::{error, info, warn};
use uuid::Uuid;

/// JSON job schema matching `@mail/shared-types` `OutboundDispatchJob`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WireOutboundJob {
    pub message_id: String,
    pub recipient_id: String,
    pub organization_id: String,
    pub domain_id: Option<String>,
    pub source_type: String,
    pub envelope_from: String,
    pub recipient_email: String,
    pub body_storage_key: String,
    pub ip_pool_id: Option<String>,
    pub attempt_no: u16,
    #[serde(default)]
    pub traceparent: Option<String>,
}

/// JSON job queued when Port 25 MX accepts an external message for local mailbox/feedback processing.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WireInboundJob {
    pub storage_key: String,
    pub envelope_from: String,
    pub recipients: Vec<String>,
    pub remote_ip: IpAddr,
    pub helo_domain: String,
    #[serde(default)]
    pub traceparent: Option<String>,
}

/// Persists accepted ingress/submission SMTP messages to `MessageStore` and dispatches them into
/// the appropriate `RabbitMQ` pipeline (`QUEUE_OUTBOUND_TX` for 587/465, `QUEUE_INBOUND_DELIVERY` for 25).
pub struct PipelineMessageSink<S> {
    role: ListenerRole,
    storage: Arc<S>,
    rabbitmq_channel: Option<Arc<Mutex<lapin::Channel>>>,
    auth_verifier: Option<Arc<InboundAuthVerifier>>,
    pg_pool: Option<PgPool>,
}

impl<S> PipelineMessageSink<S> {
    #[must_use]
    pub const fn new(
        role: ListenerRole,
        storage: Arc<S>,
        rabbitmq_channel: Option<Arc<Mutex<lapin::Channel>>>,
        auth_verifier: Option<Arc<InboundAuthVerifier>>,
    ) -> Self {
        Self {
            role,
            storage,
            rabbitmq_channel,
            auth_verifier,
            pg_pool: None,
        }
    }

    #[must_use]
    pub fn with_pg_pool(mut self, pg_pool: Option<PgPool>) -> Self {
        self.pg_pool = pg_pool;
        self
    }
}

fn extract_mime_header(raw_mime: &[u8], header_name_lower: &str) -> Option<String> {
    let text = String::from_utf8_lossy(raw_mime);
    let head = text
        .split("\r\n\r\n")
        .next()
        .or_else(|| text.split("\n\n").next())
        .unwrap_or(&text);
    let mut current_name: Option<String> = None;
    let mut current_val = String::new();

    for line in head.lines() {
        let trimmed_end = line.trim_end_matches('\r');
        if trimmed_end.starts_with(' ') || trimmed_end.starts_with('\t') {
            if current_name.is_some() {
                current_val.push(' ');
                current_val.push_str(trimmed_end.trim());
            }
            continue;
        }
        if current_name.as_deref() == Some(header_name_lower) {
            return Some(current_val.trim().to_string());
        }
        current_name = None;
        current_val.clear();
        if let Some((name, val)) = trimmed_end.split_once(':') {
            current_name = Some(name.trim().to_ascii_lowercase());
            current_val.push_str(val.trim());
        }
    }
    if current_name.as_deref() == Some(header_name_lower) {
        return Some(current_val.trim().to_string());
    }
    None
}

impl<S: MessageStore + 'static> MessageSink for PipelineMessageSink<S> {
    async fn accept_message(
        &self,
        ctx: &SessionContext,
        message: ReceivedMessage,
    ) -> std::result::Result<SmtpResponse, SmtpResponse> {
        let trace = TraceContext::new_root();
        let envelope_from = message
            .reverse_path
            .clone()
            .unwrap_or_else(|| "postmaster@localhost".to_string());

        match self.role {
            ListenerRole::ServerToServerMx => {
                self.handle_mx_ingress(
                    ctx,
                    &envelope_from,
                    message.recipients,
                    &message.data,
                    &trace,
                )
                .await
            }
            ListenerRole::AuthenticatedSubmission => {
                self.handle_submission(
                    ctx,
                    &envelope_from,
                    &message.recipients,
                    &message.data,
                    &trace,
                )
                .await
            }
        }
    }
}

struct SubmissionMetadata<'a> {
    auth_username: &'a str,
    sender_domain: &'a str,
    msg_uuid: Uuid,
    envelope_from: &'a str,
    header_from: &'a str,
    subject: &'a str,
    msg_id_header: &'a str,
    storage_key: &'a str,
    raw_mime_len: usize,
}

impl<S: MessageStore + 'static> PipelineMessageSink<S> {
    async fn handle_mx_ingress(
        &self,
        ctx: &SessionContext,
        envelope_from: &str,
        recipients: Vec<String>,
        raw_mime: &[u8],
        trace: &TraceContext,
    ) -> std::result::Result<SmtpResponse, SmtpResponse> {
        let helo = ctx.client_domain.as_deref().unwrap_or("unknown");
        let sanitized_mime = if let Some(verifier) = &self.auth_verifier {
            let report = verifier
                .verify(ctx.peer_addr.ip(), helo, envelope_from, raw_mime)
                .await
                .map_err(|_| {
                    SmtpResponse::single(550, Some("5.7.1"), "Malformed RFC 5322 headers")
                })?;
            if report.disposition == DmarcDisposition::Reject {
                return Err(SmtpResponse::single(
                    550,
                    Some("5.7.1"),
                    "Message rejected by DMARC policy",
                ));
            }
            verifier.prepend_sanitized_header(raw_mime, &report)
        } else {
            raw_mime.to_vec()
        };

        let stored = self
            .storage
            .put_message("inbound", &sanitized_mime)
            .await
            .map_err(|err| {
                error!(error = %err, "Failed persisting inbound MX payload to storage");
                SmtpResponse::service_unavailable("Temporary storage failure")
            })?;

        let msg_id = Uuid::now_v7().to_string();
        if let Some(ch_lock) = &self.rabbitmq_channel {
            let job = WireInboundJob {
                storage_key: stored.storage_key.clone(),
                envelope_from: envelope_from.to_string(),
                recipients,
                remote_ip: ctx.peer_addr.ip(),
                helo_domain: helo.to_string(),
                traceparent: Some(trace.to_traceparent()),
            };
            let bytes = serde_json::to_vec(&job)
                .map_err(|_| SmtpResponse::service_unavailable("Serialization error"))?;
            let ch = ch_lock.lock().await;
            publish_confirmed(&ch, QUEUE_INBOUND_DELIVERY, &bytes)
                .await
                .map_err(|err| {
                    error!(error = %err, "Failed publishing inbound MX job to RabbitMQ");
                    SmtpResponse::service_unavailable("Queue temporarily unavailable")
                })?;
        } else {
            info!(
                storage_key = %stored.storage_key,
                trace_id = %trace.trace_id,
                "Stored inbound MX message without RabbitMQ configured"
            );
        }

        Ok(SmtpResponse::ok(format!("2.0.0 Queued {msg_id}")))
    }

    async fn persist_submission_pg(
        pool: &PgPool,
        meta: &SubmissionMetadata<'_>,
        recipient_pairs: &mut Vec<(String, String)>,
    ) -> std::result::Result<(String, Option<String>, String), SmtpResponse> {
        let mut tx = pool.begin().await.map_err(|err| {
            error!(error = %err, "Failed opening DB transaction for SMTP submission");
            SmtpResponse::service_unavailable("Temporary database failure")
        })?;

        let cred_row = sqlx::query(
            r"SELECT c.id AS cred_id, c.organization_id AS org_id, c.revoked_at, c.expires_at,
                     o.status AS org_status, o.daily_send_limit, o.monthly_send_limit,
                     (SELECT COUNT(*)::int FROM message_recipients mr WHERE mr.organization_id = c.organization_id AND mr.created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC')) AS sent_today,
                     (SELECT COUNT(*)::int FROM message_recipients mr WHERE mr.organization_id = c.organization_id AND mr.created_at >= date_trunc('month', NOW() AT TIME ZONE 'UTC')) AS sent_month
                FROM smtp_credentials c
                JOIN organizations o ON o.id = c.organization_id
               WHERE c.username = $1
               LIMIT 1",
        )
        .bind(meta.auth_username)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| SmtpResponse::service_unavailable("Temporary database failure"))?;

        let Some(crow) = cred_row else {
            tx.rollback().await.ok();
            return Ok((
                meta.auth_username.to_string(),
                None,
                meta.envelope_from.to_string(),
            ));
        };

        let (cred_uuid, org_uuid, dom_uuid, effective_env_from) = Self::check_submission_policy_pg(
            &mut tx,
            &crow,
            meta.sender_domain,
            meta.envelope_from,
            recipient_pairs,
        )
        .await?;

        Self::insert_submission_rows_pg(
            &mut tx,
            meta,
            org_uuid,
            dom_uuid,
            cred_uuid,
            &effective_env_from,
            recipient_pairs,
        )
        .await?;

        tx.commit()
            .await
            .map_err(|_| SmtpResponse::service_unavailable("Transaction commit failed"))?;

        Ok((
            org_uuid.to_string(),
            Some(dom_uuid.to_string()),
            effective_env_from,
        ))
    }

    async fn check_submission_policy_pg(
        tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
        crow: &sqlx::postgres::PgRow,
        sender_domain: &str,
        envelope_from: &str,
        recipient_pairs: &mut Vec<(String, String)>,
    ) -> std::result::Result<(Uuid, Uuid, Uuid, String), SmtpResponse> {
        let cred_uuid: Uuid = crow
            .try_get("cred_id")
            .map_err(|_| SmtpResponse::service_unavailable("Credential lookup error"))?;
        let org_uuid: Uuid = crow
            .try_get("org_id")
            .map_err(|_| SmtpResponse::service_unavailable("Org lookup error"))?;
        let org_status: String = crow.try_get("org_status").unwrap_or_default();
        let revoked_at: Option<chrono::DateTime<chrono::Utc>> =
            crow.try_get("revoked_at").ok().flatten();
        let expires_at: Option<chrono::DateTime<chrono::Utc>> =
            crow.try_get("expires_at").ok().flatten();

        if revoked_at.is_some()
            || expires_at.is_some_and(|exp| exp <= chrono::Utc::now())
            || org_status == "suspended"
        {
            return Err(SmtpResponse::single(
                535,
                Some("5.7.8"),
                "SMTP credential is revoked, expired, or organization suspended",
            ));
        }

        let dom_row = sqlx::query(
            r"SELECT id, ownership_verified_at, sending_enabled, is_suspended,
                     custom_return_path_domain::text AS custom_return_path,
                     daily_send_limit AS domain_daily_limit,
                     (SELECT COUNT(*)::int FROM message_recipients mr JOIN messages msg ON msg.id = mr.message_id WHERE msg.domain_id = domains.id AND mr.created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC')) AS domain_sent_today
                FROM domains
               WHERE organization_id = $1 AND LOWER(domain_name::text) = $2
               LIMIT 1",
        )
        .bind(org_uuid)
        .bind(sender_domain)
        .fetch_optional(&mut **tx)
        .await
        .map_err(|_| SmtpResponse::service_unavailable("Temporary domain lookup failure"))?;

        let Some(drow) = dom_row else {
            return Err(SmtpResponse::single(
                550,
                Some("5.7.1"),
                "Sender domain is not registered under your organization",
            ));
        };
        let verified_at: Option<chrono::DateTime<chrono::Utc>> =
            drow.try_get("ownership_verified_at").ok().flatten();
        let sending_enabled: bool = drow.try_get("sending_enabled").unwrap_or(false);
        let is_suspended: bool = drow.try_get("is_suspended").unwrap_or(false);
        if verified_at.is_none() || !sending_enabled || is_suspended {
            return Err(SmtpResponse::single(
                550,
                Some("5.7.1"),
                "Sender domain is unverified, disabled, or suspended",
            ));
        }

        let dom_uuid: Uuid = drow
            .try_get("id")
            .map_err(|_| SmtpResponse::service_unavailable("Domain lookup error"))?;
        let mut effective_env_from = envelope_from.to_string();
        if let Ok(Some(ret_dom)) = drow.try_get::<Option<String>, _>("custom_return_path") {
            if !ret_dom.trim().is_empty() {
                effective_env_from = format!("bounces+{dom_uuid}@{ret_dom}");
            }
        }

        Self::filter_suppressed_recipients_pg(tx, org_uuid, recipient_pairs).await?;
        Self::enforce_submission_quotas(crow, &drow, recipient_pairs.len())?;

        Ok((cred_uuid, org_uuid, dom_uuid, effective_env_from))
    }

    async fn filter_suppressed_recipients_pg(
        tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
        org_uuid: Uuid,
        recipient_pairs: &mut Vec<(String, String)>,
    ) -> std::result::Result<(), SmtpResponse> {
        let mut filtered_pairs = Vec::with_capacity(recipient_pairs.len());
        for (rcpt_id_str, rcpt_addr) in recipient_pairs.iter() {
            let is_suppressed = sqlx::query(
                r"SELECT 1 FROM suppression_entries
                   WHERE (organization_id = $1 OR organization_id IS NULL)
                     AND LOWER(email::text) = $2
                   LIMIT 1",
            )
            .bind(org_uuid)
            .bind(rcpt_addr)
            .fetch_optional(&mut **tx)
            .await
            .ok()
            .flatten()
            .is_some();
            if !is_suppressed {
                filtered_pairs.push((rcpt_id_str.clone(), rcpt_addr.clone()));
            }
        }
        if filtered_pairs.is_empty() {
            return Err(SmtpResponse::single(
                550,
                Some("5.1.1"),
                "All recipients are on the suppression list",
            ));
        }
        *recipient_pairs = filtered_pairs;
        Ok(())
    }

    fn enforce_submission_quotas(
        crow: &sqlx::postgres::PgRow,
        drow: &sqlx::postgres::PgRow,
        rcpt_count: usize,
    ) -> std::result::Result<(), SmtpResponse> {
        let rcpt_count_i32 = i32::try_from(rcpt_count).unwrap_or(i32::MAX);
        let daily_limit: i32 = crow.try_get("daily_send_limit").unwrap_or(0);
        let sent_today: i32 = crow.try_get("sent_today").unwrap_or(0);
        if daily_limit > 0 && sent_today.saturating_add(rcpt_count_i32) > daily_limit {
            return Err(SmtpResponse::single(
                452,
                Some("4.7.1"),
                "Organization daily sending quota exceeded",
            ));
        }
        let monthly_limit: i32 = crow.try_get("monthly_send_limit").unwrap_or(0);
        let sent_month: i32 = crow.try_get("sent_month").unwrap_or(0);
        if monthly_limit > 0 && sent_month.saturating_add(rcpt_count_i32) > monthly_limit {
            return Err(SmtpResponse::single(
                452,
                Some("4.7.1"),
                "Organization monthly sending quota exceeded",
            ));
        }
        if let Ok(Some(dom_limit)) = drow.try_get::<Option<i32>, _>("domain_daily_limit") {
            let dom_sent: i32 = drow.try_get("domain_sent_today").unwrap_or(0);
            if dom_limit >= 0 && dom_sent.saturating_add(rcpt_count_i32) > dom_limit {
                return Err(SmtpResponse::single(
                    452,
                    Some("4.7.1"),
                    "Domain daily sending limit exceeded",
                ));
            }
        }
        Ok(())
    }

    async fn insert_submission_rows_pg(
        tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
        meta: &SubmissionMetadata<'_>,
        org_uuid: Uuid,
        dom_uuid: Uuid,
        cred_uuid: Uuid,
        effective_env_from: &str,
        recipient_pairs: &[(String, String)],
    ) -> std::result::Result<(), SmtpResponse> {
        let size_bytes = i32::try_from(meta.raw_mime_len).unwrap_or(i32::MAX);
        sqlx::query(
            r"INSERT INTO messages (
                id, organization_id, domain_id, source_type, direction,
                smtp_credential_id, envelope_from, header_from, subject,
                message_id_header, body_storage_key, size_bytes, state
              ) VALUES ($1, $2, $3, 'smtp', 'outbound', $4, $5::citext, $6, $7, $8, $9, $10, 'queued')",
        )
        .bind(meta.msg_uuid)
        .bind(org_uuid)
        .bind(dom_uuid)
        .bind(cred_uuid)
        .bind(effective_env_from)
        .bind(meta.header_from)
        .bind(meta.subject)
        .bind(meta.msg_id_header)
        .bind(meta.storage_key)
        .bind(size_bytes)
        .execute(&mut **tx)
        .await
        .map_err(|err| {
            error!(error = %err, "Failed inserting SMTP submitted message");
            SmtpResponse::service_unavailable("Temporary storage persistence failure")
        })?;

        for (rcpt_id_str, rcpt_addr) in recipient_pairs {
            let rcpt_uuid = Uuid::parse_str(rcpt_id_str).unwrap_or_else(|_| Uuid::now_v7());
            let rcpt_domain = rcpt_addr.rsplit_once('@').map_or("unknown", |(_, d)| d);
            sqlx::query(
                r"INSERT INTO message_recipients (
                    id, message_id, organization_id, recipient_email, recipient_domain, recipient_type, state
                  ) VALUES ($1, $2, $3, $4, $5, 'to', 'queued')",
            )
            .bind(rcpt_uuid)
            .bind(meta.msg_uuid)
            .bind(org_uuid)
            .bind(rcpt_addr)
            .bind(rcpt_domain)
            .execute(&mut **tx)
            .await
            .map_err(|_| SmtpResponse::service_unavailable("Recipient persistence failed"))?;

            sqlx::query(
                r"INSERT INTO email_events (id, organization_id, domain_id, message_id, message_recipient_id, event_type, metadata)
                  VALUES ($1, $2, $3, $4, $5, 'accepted', $6)",
            )
            .bind(Uuid::now_v7())
            .bind(org_uuid)
            .bind(dom_uuid)
            .bind(meta.msg_uuid)
            .bind(rcpt_uuid)
            .bind(serde_json::json!({
                "recipientEmail": rcpt_addr,
                "domain": meta.sender_domain,
                "sourceType": "smtp",
                "smtpCredentialId": cred_uuid.to_string(),
                "detail": "Accepted by FastConnect SMTP submission (587/465)",
            }))
            .execute(&mut **tx)
            .await
            .map_err(|_| SmtpResponse::service_unavailable("Event persistence failed"))?;
        }

        let rcpt_i64 = i64::try_from(recipient_pairs.len()).unwrap_or(1);
        let _ = sqlx::query(
            r"INSERT INTO credential_usage_buckets (
                organization_id, credential_type, credential_id, bucket_hour,
                messages_accepted, emails_submitted
              ) VALUES ($1, 'smtp', $2, date_trunc('hour', NOW()), $3, $3)
              ON CONFLICT (organization_id, credential_type, credential_id, bucket_hour)
              DO UPDATE SET
                messages_accepted = credential_usage_buckets.messages_accepted + $3,
                emails_submitted = credential_usage_buckets.emails_submitted + $3",
        )
        .bind(org_uuid)
        .bind(cred_uuid)
        .bind(rcpt_i64)
        .execute(&mut **tx)
        .await;

        Ok(())
    }

    async fn handle_submission(
        &self,
        ctx: &SessionContext,
        envelope_from: &str,
        recipients: &[String],
        raw_mime: &[u8],
        trace: &TraceContext,
    ) -> std::result::Result<SmtpResponse, SmtpResponse> {
        let auth_username = ctx
            .authenticated_user
            .as_deref()
            .unwrap_or("default-ingress");

        let sender_domain = envelope_from
            .rsplit_once('@')
            .map_or("localhost", |(_, d)| d)
            .to_ascii_lowercase();
        let subject = extract_mime_header(raw_mime, "subject").unwrap_or_default();
        let header_from =
            extract_mime_header(raw_mime, "from").unwrap_or_else(|| envelope_from.to_string());
        let msg_uuid = Uuid::now_v7();
        let msg_id_header = extract_mime_header(raw_mime, "message-id")
            .unwrap_or_else(|| format!("<{msg_uuid}@{sender_domain}>"));

        let mut resolved_org_id = auth_username.to_string();
        let mut resolved_domain_id: Option<String> = None;
        let mut effective_env_from = envelope_from.to_string();
        let mut recipient_pairs: Vec<(String, String)> = recipients
            .iter()
            .map(|r| (Uuid::now_v7().to_string(), r.trim().to_ascii_lowercase()))
            .collect();

        let stored = self
            .storage
            .put_message(auth_username, raw_mime)
            .await
            .map_err(|err| {
                error!(error = %err, "Failed persisting submission SMTP payload to storage");
                SmtpResponse::service_unavailable("Temporary storage failure")
            })?;

        if let Some(pool) = &self.pg_pool {
            let meta = SubmissionMetadata {
                auth_username,
                sender_domain: &sender_domain,
                msg_uuid,
                envelope_from,
                header_from: &header_from,
                subject: &subject,
                msg_id_header: &msg_id_header,
                storage_key: &stored.storage_key,
                raw_mime_len: raw_mime.len(),
            };
            let (org_id, dom_id, env_from) =
                Self::persist_submission_pg(pool, &meta, &mut recipient_pairs).await?;
            resolved_org_id = org_id;
            resolved_domain_id = dom_id;
            effective_env_from = env_from;
        }

        let msg_id = msg_uuid.to_string();
        if let Some(ch_lock) = &self.rabbitmq_channel {
            let ch = ch_lock.lock().await;
            for (rcpt_id, rcpt_email) in &recipient_pairs {
                let job = WireOutboundJob {
                    message_id: msg_id.clone(),
                    recipient_id: rcpt_id.clone(),
                    organization_id: resolved_org_id.clone(),
                    domain_id: resolved_domain_id.clone(),
                    source_type: "smtp".to_string(),
                    envelope_from: effective_env_from.clone(),
                    recipient_email: rcpt_email.clone(),
                    body_storage_key: stored.storage_key.clone(),
                    ip_pool_id: None,
                    attempt_no: 1,
                    traceparent: Some(trace.to_traceparent()),
                };
                let bytes = serde_json::to_vec(&job)
                    .map_err(|_| SmtpResponse::service_unavailable("Serialization error"))?;
                publish_confirmed(&ch, QUEUE_OUTBOUND_TX, &bytes)
                    .await
                    .map_err(|err| {
                        error!(error = %err, "Failed publishing SMTP submission job to RabbitMQ");
                        SmtpResponse::service_unavailable("Queue temporarily unavailable")
                    })?;
            }
        } else {
            info!(
                storage_key = %stored.storage_key,
                recipients = recipient_pairs.len(),
                trace_id = %trace.trace_id,
                "Stored SMTP submission message without RabbitMQ configured"
            );
        }

        Ok(SmtpResponse::ok(format!("2.0.0 Queued {msg_id}")))
    }
}

/// Runs a concurrent late-ACK `RabbitMQ` consumer for outbound SMTP deliveries.
///
/// Only acknowledges (`basic_ack`) each AMQP delivery AFTER [`DeliveryEngine::process_job`]
/// finishes and persists state durably (`timing.persist_succeeded == true`), or dead-letters
/// malformed payloads. On drain or shutdown, cancels consumption and drains all in-flight tasks.
///
/// # Errors
/// Returns an error if `RabbitMQ` channel or `QoS` setup fails.
pub async fn run_rabbitmq_outbound_consumer<R, S, P>(
    rmq: Arc<RabbitMqClient>,
    queue_name: String,
    pool_kind: DeliveryPoolKind,
    engine: Arc<DeliveryEngine<R, S, P>>,
    draining: Arc<AtomicBool>,
    mut shutdown: watch::Receiver<bool>,
) -> Result<()>
where
    R: MxResolver + 'static,
    S: MessageStore + 'static,
    P: DeliveryStateStore + 'static,
{
    let prefetch: usize = match pool_kind {
        DeliveryPoolKind::Transactional => 64,
        DeliveryPoolKind::Bulk => 32,
    };
    let channel = rmq.create_confirm_channel().await?;
    channel
        .basic_qos(
            u16::try_from(prefetch).unwrap_or(64),
            BasicQosOptions::default(),
        )
        .await?;

    let consumer_tag = format!("mail-engine-{queue_name}");
    let mut consumer = channel
        .basic_consume(
            &queue_name,
            &consumer_tag,
            BasicConsumeOptions::default(),
            FieldTable::default(),
        )
        .await?;
    let sem = Arc::new(Semaphore::new(prefetch));
    let mut in_flight = JoinSet::new();
    info!(queue = %queue_name, prefetch, "Starting late-ACK RabbitMQ outbound worker consumer");

    loop {
        while let Some(joined) = in_flight.try_join_next() {
            if let Err(err) = joined {
                error!(error = %err, "Outbound delivery worker task panicked");
            }
        }
        while draining.load(Ordering::Relaxed) {
            if *shutdown.borrow() {
                break;
            }
            sleep(Duration::from_millis(250)).await;
        }
        if *shutdown.borrow() {
            break;
        }

        tokio::select! {
            delivery_opt = consumer.next() => {
                match delivery_opt {
                    Some(Ok(delivery)) => {
                        let Ok(permit) = Arc::clone(&sem).acquire_owned().await else {
                            break;
                        };
                        let eng = Arc::clone(&engine);
                        let q = queue_name.clone();
                        in_flight.spawn(async move {
                            let _permit = permit;
                            handle_outbound_delivery(delivery, &q, pool_kind, &eng).await;
                        });
                    }
                    Some(Err(err)) => {
                        warn!(queue = %queue_name, error = %err, "RabbitMQ outbound consumer stream error");
                        break;
                    }
                    None => break,
                }
            }
            _ = shutdown.changed() => {
                if *shutdown.borrow() {
                    info!(queue = %queue_name, "Stopping RabbitMQ outbound consumer intake");
                    break;
                }
            }
        }
    }

    let _ = channel
        .basic_cancel(&consumer_tag, BasicCancelOptions::default())
        .await;
    while let Some(joined) = in_flight.join_next().await {
        if let Err(err) = joined {
            error!(error = %err, "In-flight outbound worker panicked during drain");
        }
    }
    info!(queue = %queue_name, "RabbitMQ outbound consumer drained");
    Ok(())
}

async fn handle_outbound_delivery<R, S, P>(
    delivery: lapin::message::Delivery,
    queue_name: &str,
    pool_kind: DeliveryPoolKind,
    engine: &DeliveryEngine<R, S, P>,
) where
    R: MxResolver + 'static,
    S: MessageStore + 'static,
    P: DeliveryStateStore + 'static,
{
    let wire: WireOutboundJob = match serde_json::from_slice(&delivery.data) {
        Ok(parsed) => parsed,
        Err(err) => {
            warn!(queue = %queue_name, error = %err, "Dead-lettering invalid WireOutboundJob JSON");
            let _ = delivery
                .nack(BasicNackOptions {
                    multiple: false,
                    requeue: false,
                })
                .await;
            return;
        }
    };

    let trace_id = wire
        .traceparent
        .as_deref()
        .and_then(TraceContext::from_traceparent)
        .map_or_else(
            || TraceContext::new_root().trace_id,
            |t| t.child_span().trace_id,
        );

    info!(
        trace_id = %trace_id,
        message_id = %wire.message_id,
        recipient = %wire.recipient_email,
        pool = pool_kind.as_str(),
        "Executing late-ACK outbound SMTP delivery job"
    );

    let job = DeliveryJob {
        message_id: wire.message_id,
        recipient_id: wire.recipient_id,
        organization_id: wire.organization_id,
        pool: pool_kind,
        envelope_from: wire.envelope_from,
        recipient_email: wire.recipient_email,
        body_storage_key: wire.body_storage_key,
        bind_ip: None,
        attempt_no: wire.attempt_no.max(1),
        enqueued_at: Instant::now(),
    };

    let timing = engine.process_job(job).await;
    if timing.persist_succeeded {
        if let Err(err) = delivery.ack(BasicAckOptions::default()).await {
            warn!(error = %err, "Failed ACKing completed outbound delivery");
        }
    } else {
        warn!(queue = %queue_name, "State persistence failed; NACK-requeueing outbound delivery");
        let _ = delivery
            .nack(BasicNackOptions {
                multiple: false,
                requeue: true,
            })
            .await;
    }
}

/// Consumes `mail.inbound.delivery` and executes local `Dovecot` LMTP / bounce feedback processing.
///
/// # Errors
/// Returns an error if `RabbitMQ` channel setup fails.
pub async fn run_rabbitmq_inbound_consumer<R, S, M, F>(
    rmq: Arc<RabbitMqClient>,
    processor: Arc<InboundProcessor<R, S, M, F>>,
    mut shutdown: watch::Receiver<bool>,
) -> Result<()>
where
    R: InboundRouter + 'static,
    S: MessageStore + 'static,
    M: MailboxDeliverer + 'static,
    F: FeedbackStore + 'static,
{
    let channel = rmq.create_confirm_channel().await?;
    let consumer_tag = format!("mail-engine-{QUEUE_INBOUND_DELIVERY}");
    info!(
        queue = QUEUE_INBOUND_DELIVERY,
        "Starting RabbitMQ inbound delivery consumer"
    );

    tokio::select! {
        res = consume_queue(&channel, QUEUE_INBOUND_DELIVERY, &consumer_tag, 16, move |payload| {
            let proc_ref = Arc::clone(&processor);
            async move {
                let wire: WireInboundJob = serde_json::from_slice(&payload).map_err(|err| {
                    ConsumeFailure::DeadLetter(format!("invalid WireInboundJob JSON: {err}"))
                })?;

                let report = proc_ref
                    .process_message(&wire.envelope_from, &wire.recipients, &wire.storage_key)
                    .await
                    .map_err(|err| {
                        warn!(error = %err, storage_key = %wire.storage_key, "Inbound delivery processing failed");
                        ConsumeFailure::Transient(err.to_string())
                    })?;

                if report.lmtp_failed.iter().any(|(_, code, _)| (400..500).contains(code)) {
                    return Err(ConsumeFailure::Transient(
                        "Temporary LMTP 4xx failure on Dovecot".to_string(),
                    ));
                }

                Ok(())
            }
        }) => {
            res?;
        }
        _ = shutdown.changed() => {
            if *shutdown.borrow() {
                info!("Shutting down RabbitMQ inbound delivery consumer");
            }
        }
    }

    Ok(())
}
