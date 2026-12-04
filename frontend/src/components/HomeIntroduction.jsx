import { SITE_DESCRIPTION } from '../routing/publicRoutes'

export default function HomeIntroduction() {
  return <p data-site-introduction className="site-footer__description">{SITE_DESCRIPTION}</p>
}
