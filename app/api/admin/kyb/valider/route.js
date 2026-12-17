// POST /api/admin/kyb/valider
// Body : { commercant_id }
// Auth : JWT user dans header Authorization (verification email admin cote serveur)
//
// Effets en chaine :
// 1) UPDATE commercants : kyb_statut='valide', kyb_valide_at=now(), kyb_valide_par=admin.id, kyb_motif_rejet=null
// 2) INSERT admin_validations (log avec action='kyb_valide')
// 3) Email Resend au commercant (non bloquant)

import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { envoyerAuCommercant, emailKYBValide } from '@/lib/resend'
import { creerSubscriptionAutomatique } from '@/lib/stripe-billing'
import { OFFRE_UNIQUE } from '@/lib/plans'
import { adminVerifie } from '@/lib/api-auth'
import { DECLARATION_VERSION } from '@/lib/declaration'


export async function POST(request) {
  try {
    const { commercant_id } = await request.json()
    if (!commercant_id) {
      return NextResponse.json({ ok: false, error: 'commercant_id requis' }, { status: 400 })
    }

    const authHeader = request.headers.get('authorization') || ''
    const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim()
    if (!accessToken) {
      return NextResponse.json({ ok: false, error: 'non authentifie' }, { status: 401 })
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      { global: { headers: { Authorization: `Bearer ${accessToken}` } } }
    )

    const { data: { user } } = await supabase.auth.getUser()
    if (!user || !(await adminVerifie(request, user))) {
      return NextResponse.json({ ok: false, error: 'acces refuse' }, { status: 403 })
    }

    // 0) 🔴 PAS DE VALIDATION SANS DÉCLARATION SUR L'HONNEUR (09/10). Elle
    // remplace la carte d'identité : un dossier sans elle n'a rien qui engage
    // le déclarant. On le rejette, il la coche en renvoyant son dossier.
    const { data: avant, error: errAvant } = await supabase
      .from('commercants')
      .select('declaration_version')
      .eq('id', commercant_id)
      .maybeSingle()
    if (errAvant) {
      return NextResponse.json({ ok: false, error: `lecture echouee : ${errAvant.message}` }, { status: 500 })
    }
    if (!avant) {
      return NextResponse.json({ ok: false, error: 'commercant introuvable' }, { status: 404 })
    }
    if (avant.declaration_version !== DECLARATION_VERSION) {
      return NextResponse.json({
        ok: false,
        error: 'Pas de declaration sur l honneur en vigueur : rejette le dossier en demandant de le renvoyer.',
      }, { status: 409 })
    }

    // 1) Update commercant + recup colonnes necessaires pour la creation Stripe
    const { data: commercant, error: errC } = await supabase
      .from('commercants')
      .update({
        kyb_statut: 'valide',
        kyb_valide_at: new Date().toISOString(),
        kyb_valide_par: user.id,
        kyb_motif_rejet: null,
      })
      .eq('id', commercant_id)
      // ⚠️ `created_at` : la fin d'essai se compte depuis l'inscription
      // (`trialEndCommercant`), et sans elle la création Stripe refuse.
      .select('id, nom, email, telephone, adresse, plan, bce, stripe_customer_id, stripe_subscription_id, created_at')
      .single()
    if (errC || !commercant) {
      return NextResponse.json({ ok: false, error: `update echoue : ${errC?.message}` }, { status: 500 })
    }

    // 2) Log de l'action (table admin_validations existante, action='kyb_valide')
    // 🔴 CETTE ÉCRITURE ÉCHOUAIT TOUJOURS, EN SILENCE (relevé du 09/10) : la
    // contrainte du journal n'admettait pas `kyb_valide`, et personne ne lisait
    // l'erreur. Aucune décision KYB n'a jamais été journalisée. La contrainte
    // est élargie (MIGRATION_VERIFICATION_1) et l'erreur est lue. Elle ne
    // bloque pas : la décision est prise, le journal le dit à l'admin.
    const { error: errJournal } = await supabase.from('admin_validations').insert({
      commercant_id,
      action: 'kyb_valide',
      motif: null,
      validated_by_email: user.email,
    })
    if (errJournal) console.error('[admin/kyb/valider] journal non ecrit', { commercant_id, msg: errJournal.message })

    // 3) Offre de lancement : si le commercant est sur un plan payant
    //    (communiquer ou vendre) ET qu'il n'a pas deja une subscription Stripe,
    //    on la cree maintenant. Fin d'essai (17/12) : le plus tard de la
    //    validation + 30 jours, du 1er mars pour le régime de lancement, et
    //    des 100 jours des CGU d'octobre (`trialEndCommercant`, lib/lancement.js).
    //    Non bloquant : on log et on continue meme si Stripe rate (Alex
    //    peut reessayer manuellement depuis le dashboard).
    // ✅ OFFRE UNIQUE (Alex, 17/12) : PLUS AUCUN ABONNEMENT N'EST CRÉÉ. Tout
    // est inclus pour tous ; le mois au-delà du seuil se facture par la
    // facture mensuelle (étape 8 du plan), jamais par un abonnement Stripe.
    // Un abonnement créé ici serait à annuler avant le 20/02, et ses rappels
    // annonceraient un prélèvement que rien ne justifie.
    let stripeResult = { ok: false, reason: 'skip (offre unique, aucun abonnement)' }
    const planPayant = !OFFRE_UNIQUE && (commercant.plan === 'communiquer' || commercant.plan === 'vendre')
    if (planPayant && !commercant.stripe_subscription_id) {
      try {
        const { subscription, deferred } = await creerSubscriptionAutomatique({
          commercant,
          targetPlan: commercant.plan,
          supabaseAdmin: supabase,
        })
        stripeResult = {
          ok: true,
          subscriptionId: subscription.id,
          trialEnd: subscription.trial_end,
          trialDeferred: deferred,
        }
      } catch (e) {
        console.error('[admin/kyb/valider] creation Stripe Subscription echec', {
          commercantId: commercant.id,
          plan: commercant.plan,
          error: e?.message,
        })
        stripeResult = { ok: false, reason: e?.message || 'erreur Stripe inconnue' }
      }
    } else if (planPayant) {
      stripeResult = { ok: false, reason: 'subscription Stripe deja existante' }
    }

    // 4) Email au commercant (non bloquant)
    let emailResult = { ok: false, error: 'pas d\'email destinataire' }
    if (commercant.email) {
      emailResult = await envoyerAuCommercant({
        to: commercant.email,
        subject: `Verification entreprise validee, ${commercant.nom}`,
        html: emailKYBValide({ nom: commercant.nom }),
      })
    }

    return NextResponse.json({
      ok: true,
      commercant_id,
      email: emailResult.ok ? 'envoye' : `echec : ${emailResult.error}`,
      journal: errJournal ? `echec : ${errJournal.message}` : 'ecrit',
      stripe: stripeResult,
    })
  } catch (e) {
    console.error('[admin/kyb/valider] erreur', e)
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 })
  }
}
