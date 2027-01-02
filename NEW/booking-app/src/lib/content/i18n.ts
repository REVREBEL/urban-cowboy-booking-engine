import { getLang } from "@lib/utils/lang";

type Entry = string | ((p: Record<string, unknown>) => string);

const DICT = {
  "meta.title": {
    fr: "Urban Cowboy — Réservez votre séjour",
    en: "Urban Cowboy — Book your stay",
  },
  "header.bestPrice": {
    fr: "Meilleur prix garanti en direct",
    en: "Best price guaranteed, direct",
  },
  "header.home": {
    fr: "Accueil Urban Cowboy",
    en: "Urban Cowboy home",
  },
  "hotelError.msg": {
    fr: "Impossible de charger la configuration de l'hôtel.",
    en: "Unable to load the hotel configuration.",
  },
  "common.retry": {
    fr: "Réessayer",
    en: "Try again",
  },
  "common.restoring": {
    fr: "Restauration de votre sélection…",
    en: "Restoring your selection…",
  },
  "footer.language": {
    fr: "Langue",
    en: "Language",
  },
  "contact.open": {
    fr: "Aide & contact",
    en: "Help & contact",
  },
  "contact.title": {
    fr: "Besoin d'aide ?",
    en: "Need a hand?",
  },
  "contact.subtitle": {
    fr: "Notre réception vous répond directement.",
    en: "Our front desk answers you directly.",
  },
  "contact.call": {
    fr: "Appeler la réception",
    en: "Call the front desk",
  },
  "contact.email": {
    fr: "Écrire un e-mail",
    en: "Send an email",
  },
  "contact.share": {
    fr: "Partager ma sélection",
    en: "Share my selection",
  },
  "contact.copied": {
    fr: "Lien copié",
    en: "Link copied",
  },
  "contact.shareTitle": {
    fr: "Ma sélection — Urban Cowboy",
    en: "My selection — Urban Cowboy",
  },
  "contact.shareText": {
    fr: "Voici ma sélection de séjour chez Urban Cowboy :",
    en: "Here's my stay selection at Urban Cowboy:",
  },
  "contact.close": {
    fr: "Fermer",
    en: "Close",
  },
  "err.unexpected": {
    fr: "Une erreur inattendue est survenue. Merci de réessayer.",
    en: "An unexpected error occurred. Please try again.",
  },
  "err.network": {
    fr: "Connexion impossible. Vérifiez votre réseau et réessayez.",
    en: "Couldn't connect. Check your network and try again.",
  },
  "err.timeout": {
    fr: "Le service de réservation met trop de temps à répondre. Réessayez dans un instant.",
    en: "The booking service is taking too long to respond. Please try again in a moment.",
  },
  "err.unreachable": {
    fr: "Le service de réservation est momentanément indisponible.",
    en: "The booking service is temporarily unavailable.",
  },
  "err.generic": {
    fr: "Le service de réservation a renvoyé une erreur. Merci de réessayer.",
    en: "The booking service returned an error. Please try again.",
  },
  "extras.serviceSection": {
    fr: "Services sur demande",
    en: "Requested Services",
  },
  "extras.transferTitle": {
    fr: "Transfert aéroport / gare",
    en: "Airport / Train Transfer",
  },
  "extras.transferDesc": {
    fr: "Notre concierge vous recontacte après la réservation pour organiser votre arrivée privée.",
    en: "Our concierge follows up after booking to coordinate private arrival transportation.",
  },
  "extras.transferBadge": {
    fr: "Sur devis",
    en: "Quoted separately",
  },
  "upgrade.title": {
    fr: "Surclassez votre séjour",
    en: "Upgrade Your Stay",
  },
  "upgrade.subtitle": {
    fr: "Découvrez nos catégories supérieures disponibles aux mêmes dates.",
    en: "Explore higher-tier rooms available for your exact dates.",
  },
  "upgrade.backLabel": {
    fr: "Retour aux coordonnées",
    en: "Back to Guest Details",
  },
  "upgrade.currentChoice": {
    fr: "Votre choix actuel",
    en: "Current selection",
  },
  "upgrade.bestAlready": {
    fr: "Vous avez déjà la meilleure chambre disponible",
    en: "You already have our top available room",
  },
  "upgrade.noneAvailable": {
    fr: "Aucun surclassement supplémentaire n'est disponible pour ces dates.",
    en: "No higher-tier room upgrades are available for these dates.",
  },
  "upgrade.countAvailable": {
    fr: (p) => `${p.count} surclassement${Number(p.count) === 1 ? "" : "s"} disponible${Number(p.count) === 1 ? "" : "s"}`,
    en: (p) => `${p.count} upgrade${Number(p.count) === 1 ? "" : "s"} available`,
  },
  "upgrade.perStay": {
    fr: "pour le séjour",
    en: "per stay",
  },
  "upgrade.persons": {
    fr: (p) => `${p.count} pers.`,
    en: (p) => `${p.count} guest${Number(p.count) === 1 ? "" : "s"}`,
  },
  "upgrade.beds": {
    fr: (p) => `${p.count} lit${Number(p.count) === 1 ? "" : "s"}`,
    en: (p) => `${p.count} bed${Number(p.count) === 1 ? "" : "s"}`,
  },
  "upgrade.soit": {
    fr: "Soit",
    en: "Total",
  },
  "upgrade.nights": {
    fr: (p) => `${p.count} nuit${Number(p.count) === 1 ? "" : "s"}`,
    en: (p) => `${p.count} night${Number(p.count) === 1 ? "" : "s"}`,
  },
  "upgrade.selectedRemove": {
    fr: "Surclassement sélectionné · Retirer",
    en: "Upgrade selected · Revert",
  },
  "upgrade.upgradeFor": {
    fr: "Surclasser pour",
    en: "Upgrade for",
  },
  "upgrade.continueWith": {
    fr: "Continuer avec ce surclassement",
    en: "Continue with upgrade",
  },
  "upgrade.noThanks": {
    fr: "Non merci, garder ma chambre",
    en: "No thanks, keep my room",
  },
  "upgrade.continueToExtras": {
    fr: "Continuer vers les extras",
    en: "Continue to Extras",
  },
  "upgradeBenefit.space": {
    fr: (p) => `Catégorie supérieure : ${p.label}`,
    en: (p) => `Upgraded space: ${p.label}`,
  },
  "upgradeBenefit.capacity": {
    fr: (p) => `Jusqu'à ${p.count} personnes (+${p.delta})`,
    en: (p) => `Sleeps up to ${p.count} (+${p.delta})`,
  },
  "upgradeBenefit.beds": {
    fr: (p) => `+${p.count} lit${Number(p.count) === 1 ? "" : "s"} supplémentaire${Number(p.count) === 1 ? "" : "s"}`,
    en: (p) => `+${p.count} additional bed${Number(p.count) === 1 ? "" : "s"}`,
  },
  "upgradeBenefit.comfort": {
    fr: "Plus d'espace et de confort",
    en: "More space and signature Cowboy details",
  },
} satisfies Record<string, { fr: Entry; en: Entry }>;

export type TKey = keyof typeof DICT;

export function t(key: TKey, params?: Record<string, unknown>): string {
  const entry = DICT[key];
  const val = (entry[getLang()] ?? entry.en) as Entry;
  return typeof val === "function" ? val(params ?? {}) : val;
}
