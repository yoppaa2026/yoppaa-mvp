import { getLandingMode } from '@/lib/landing-mode'
import { resolveReferentNom } from '@/lib/kit-resolve'
// « le 1er octobre 2026 » ou « très bientôt » tant que l'ouverture est à confirmer.
import { quandOuverture, avantLancement } from '@/lib/lancement'
import { SEUIL_GRATUIT_MOIS } from '@/lib/offre'

// La fin de la description de la landing : la date tant qu'on est avant
// l'ouverture, ce qu'on peut faire une fois ouvert.
function finDescription() {
  return avantLancement()
    ? `Lancement ${quandOuverture({ avecAnnee: true })}.`
    : 'Gratuit pour les habitants, sur l’App Store, Google Play et le web.'
}
import { jsonLdLandingString } from '@/lib/seo-landing'
import LandingTeasing from './components/LandingTeasing'
import LandingReveal from './components/LandingReveal'
import RedirectionAppNative from './components/RedirectionAppNative'

// Page d'accueil / : bascule automatique Teasing → Reveal selon NEXT_PUBLIC_REVEAL_DATE.
// Mode Teasing (avant le 1er août 10h) → page minimaliste mysterieuse.
// Mode Reveal (apres) → LandingReveal complete (mockups app + formules + preinscription).
//
// L'ancienne home /commander reste accessible directement via /commander.

export const dynamic = 'force-dynamic'  // sinon Next.js cache la page statique

// Metadata par phase : mystere avant le reveal, pitch complet apres.
export async function generateMetadata() {
  const mode = getLandingMode()
  if (mode === 'reveal') {
    return {
      // Sans tiret cadratin (règle d'écriture d'Alex), comme le reste du site.
      title: 'Yoppaa, ton quartier dans ta poche',
      // ✅ APRÈS L'OUVERTURE (14/10) : « Lancement le … » serait resté dans
      // Google des semaines après la date. La page est dynamique, la phrase
      // bascule d'elle-même.
      // ✅ Offre unique (17/12) : l'offre se lit dès le résultat Google.
      description: `L'app belge des commerces de quartier : Click & Collect, rendez-vous en ligne, deals du jour. Pour les commerçants, tout est inclus, gratuit jusqu'à ${SEUIL_GRATUIT_MOIS} commandes par mois, 0 % de commission Yoppaa. ${finDescription()}`,
      // Le layout racine met tout le site en noindex tant que
      // NEXT_PUBLIC_SEO_INDEX n'est pas 'true', parce que les fiches
      // contiennent encore des commerçants de test. La landing dévoilée, elle,
      // n'expose aucune donnée de test et doit être trouvable dès maintenant :
      // on écrase donc la règle héritée, uniquement ici.
      robots: { index: true, follow: true },
      alternates: { canonical: 'https://www.yoppaa.app' },
      openGraph: {
        title: 'Yoppaa, ton quartier dans ta poche',
        description: `L'app belge des commerces de quartier. 0% de commission Yoppaa pour les commerçants. ${finDescription()}`,
        type: 'website',
        locale: 'fr_BE',
        images: [{ url: '/og-share.png', width: 640, height: 640, alt: 'Yoppaa' }],
      },
      twitter: {
        card: 'summary',
        images: ['/og-share.png'],
      },
    }
  }
  return {
    title: 'Yoppaa — Quelque chose se prépare dans ton quartier',
    description: 'Un projet belge. Un projet pour ton quartier. Grande annonce le 1er août 2026.',
    openGraph: {
      title: 'Yoppaa — Quelque chose se prépare dans ton quartier',
      description: 'Un projet belge. Un projet pour ton quartier. Grande annonce le 1er août 2026.',
      type: 'website',
      locale: 'fr_BE',
      images: [{ url: '/og-share.png', width: 640, height: 640, alt: 'Yoppaa' }],
    },
    twitter: {
      card: 'summary',
      images: ['/og-share.png'],
    },
  }
}

export default async function Home({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  // Attribution / bandeau référent : ?ref=<slug commercant> (liens du Kit lancement).
  // On résout le nom côté serveur (service_role) pour afficher « <Nom> t'invite ».
  const sp = await searchParams
  // Aperçu interne avant le jour J : ?apercu=reveal-2026 force la LandingReveal
  // (validation visuelle en prod sans toucher aux env vars). Sans effet apres le 1/08.
  const mode = sp?.apercu === 'reveal-2026' ? 'reveal' : getLandingMode()
  const refBrut = Array.isArray(sp?.ref) ? sp.ref[0] : sp?.ref
  const referent = refBrut ? await resolveReferentNom(refBrut) : null

  // Données structurées : elles ne sont posées QUE sur la landing dévoilée,
  // parce que le balisage doit décrire ce que la page montre. Le mode teasing
  // n'affiche ni formules ni tarifs : les baliser serait faux, et Google
  // sanctionne un balisage qui promet ce que l'écran ne contient pas.
  // 🔴 L'APP DES STORES N'OUVRE PAS SUR LA VITRINE COMMERÇANTE, et il en faut
  // un exemplaire dans CHAQUE branche : le mode teasing n'est pas une exception
  // le jour où on y revient. Voir le composant pour ce que ça coûtait en revue.
  // ⚠️ Sans effet dans un navigateur et dans la PWA, qui gardent la landing.
  if (mode !== 'reveal') {
    return (
      <>
        <RedirectionAppNative />
        <LandingTeasing referent={referent} />
      </>
    )
  }

  return (
    <>
      <RedirectionAppNative />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdLandingString() }}
      />
      <LandingReveal referent={referent} />
    </>
  )
}
