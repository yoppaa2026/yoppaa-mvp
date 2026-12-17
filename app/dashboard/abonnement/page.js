// ═══════════════════════════════════════════════════════════════════════════
// /dashboard/abonnement : PLUS RIEN À Y CHOISIR (offre unique, Alex, 17/12)
// ═══════════════════════════════════════════════════════════════════════════
//
// ✅ Une seule offre, Yoppaa Pro, tout inclus pour tous : il n'y a plus de
// formule à prendre ni d'abonnement à ouvrir (la route `billing/checkout`
// répond 410). Cette page vendait les trois formules ; elle renvoie
// désormais vers « Mon compte », qui dit l'offre, le seuil et le prix.
//
// ⚠️ LA ROUTE RESTE, ET C'EST VOULU : les emails de facturation déjà envoyés,
// le retour du portail Stripe et les favoris des commerçants pointent ici.
// Une adresse qui mène à « Mon compte » vaut mieux qu'une page 404.
import { redirect } from 'next/navigation'

export default function AbonnementPage() {
  redirect('/dashboard?onglet=config&config=compte')
}
