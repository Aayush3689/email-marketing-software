import { sanitizePreviewHtml } from './marketingDraftHelpers.js';

export function TemplateThumbnail({
  htmlBody,
  title,
  heightClass = 'h-48',
}: {
  htmlBody: string;
  title: string;
  heightClass?: string;
}) {
  return (
    <div
      className={`relative w-full overflow-hidden rounded-lg border border-[var(--color-border)] bg-white ${heightClass}`}
    >
      <iframe
        title={title}
        sandbox=""
        tabIndex={-1}
        srcDoc={sanitizePreviewHtml(htmlBody)}
        className="pointer-events-none origin-top-left border-0 bg-white"
        style={{
          width: '250%',
          height: '250%',
          transform: 'scale(0.4)',
        }}
      />
    </div>
  );
}
