import './ContentHeading.css'

export function RankingHeadingIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 7H2.75v2a4 4 0 0 0 4.5 4M18 7h3.25v2a4 4 0 0 1-4.5 4M12 16v5M6.75 21h10.5" />
      <path d="M6 4.5h12v5.75a6 6 0 0 1-12 0z" />
    </svg>
  )
}

export function DiscoveryHeadingIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="10" cy="10" r="7.25" />
      <path d="M6.2 9.2a3.9 3.9 0 0 1 3-3M15.25 15.25l6 6" />
    </svg>
  )
}

export function TagHeadingIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M3.75 5.25v6.1c0 .5.2 1 .56 1.35l7.8 7.8a1.8 1.8 0 0 0 2.55 0l6.2-6.2a1.8 1.8 0 0 0 0-2.55l-7.8-7.8a1.9 1.9 0 0 0-1.35-.55h-6.1a1.9 1.9 0 0 0-1.86 1.85Z" />
      <circle cx="8" cy="7.8" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  )
}

export default function ContentHeading({ as: Heading = 'h1', id, title, description, detail, note, meta, action, backToTopTarget = false }) {
  return (
    <header className={`kb-content-heading kb-content-heading--${Heading}`}>
      <div className="kb-content-heading__copy">
        <Heading id={id} data-back-to-top-target={backToTopTarget ? '' : undefined} tabIndex={backToTopTarget ? -1 : undefined}>{title}</Heading>
        {description && <p className="kb-content-heading__description">{description}</p>}
        {detail && <p className="kb-content-heading__note">{detail}</p>}
        {meta && <div className="kb-content-heading__meta">{meta}</div>}
        {note && (
          <p className="kb-content-heading__note kb-content-heading__note--star">
            <span aria-hidden="true">★</span>
            <span>{note}</span>
          </p>
        )}
      </div>
      {action && <div className="kb-content-heading__action">{action}</div>}
    </header>
  )
}
