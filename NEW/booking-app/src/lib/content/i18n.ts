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
} satisfies Record<string, { fr: Entry; en: Entry }>;

export type TKey = keyof typeof DICT;

export function t(key: TKey, params?: Record<string, unknown>): string {
  const entry = DICT[key];
  const val = (entry[getLang()] ?? entry.en) as Entry;
  return typeof val === "function" ? val(params ?? {}) : val;
}
