/** The words around the answer (labels, titles, buttons), in the language of the answer. */

export type LanguageCode = "en" | "fr" | "de" | "it";

export interface Labels {
  locale: string; // for the dates
  eligible: string;
  notEligible: string;
  special: string;
  question: string;
  calculated: string;
  thought: (seconds: number) => string;
  eligibleFor: string; // followed by the amount
  eligibleGeneric: [string, string, string]; // before / bold / after
  noCompensation: string;
  titles: Record<string, string>; // not-eligible reasons
  specialTitle: string;
  nextStep: string;
  nextStepBefore: string; // before the word Claim
  nextStepAfter: string; // after the word Claim
  submitBy: (date: string) => string;
  delay: string;
  rate: string;
  submitByLabel: string;
  minutes: string;
  openForm: string;
  sources: string;
  endChat: string;
}

const en: Labels = {
  locale: "en-GB",
  eligible: "Eligible",
  notEligible: "Not eligible",
  special: "Special case",
  question: "More information needed",
  calculated: "Calculated from SBB rules",
  thought: (n) => `Thought for ${n} secs`,
  eligibleFor: "You’re eligible for",
  eligibleGeneric: ["You’re ", "eligible", " for compensation"],
  noCompensation: "No compensation is due",
  titles: {
    below_minimum: "Below the CHF 5 minimum",
    deadline: "The claim deadline has passed",
    deadline_passed: "The claim deadline has passed",
    delay_too_short: "The delay is under 60 minutes",
    transport_mode: "This transport is not covered",
  },
  specialTitle: "This needs a closer look",
  nextStep: "Next step: claim your compensation",
  nextStepBefore: "Press the ",
  nextStepAfter:
    " button below. You will confirm your journey and ticket, choose how you want to be paid, then submit the claim.",
  submitBy: (date) => ` Submit it by ${date}.`,
  delay: "DELAY",
  rate: "RATE",
  submitByLabel: "SUBMIT BY",
  minutes: "Min",
  openForm: "Open the online form",
  sources: "Sources",
  endChat: "End Chat",
};

const fr: Labels = {
  locale: "fr-CH",
  eligible: "Éligible",
  notEligible: "Non éligible",
  special: "Cas particulier",
  question: "Informations manquantes",
  calculated: "Calculé selon les règles CFF",
  thought: (n) => `Réflexion : ${n} s`,
  eligibleFor: "Vous avez droit à",
  eligibleGeneric: ["Vous avez ", "droit", " à une indemnisation"],
  noCompensation: "Aucune indemnisation n’est due",
  titles: {
    below_minimum: "Sous le minimum de CHF 5",
    deadline: "Le délai de demande est dépassé",
    deadline_passed: "Le délai de demande est dépassé",
    delay_too_short: "Le retard est inférieur à 60 minutes",
    transport_mode: "Ce moyen de transport n’est pas couvert",
  },
  specialTitle: "Ce cas demande un examen plus précis",
  nextStep: "Prochaine étape : demander votre indemnisation",
  nextStepBefore: "Appuyez sur le bouton ",
  nextStepAfter:
    " ci-dessous. Vous confirmerez votre trajet et votre billet, choisirez le mode de paiement, puis enverrez la demande.",
  submitBy: (date) => ` Envoyez-la avant le ${date}.`,
  delay: "RETARD",
  rate: "TAUX",
  submitByLabel: "DATE LIMITE",
  minutes: "min",
  openForm: "Ouvrir le formulaire en ligne",
  sources: "Sources",
  endChat: "Terminer le chat",
};

const de: Labels = {
  locale: "de-CH",
  eligible: "Berechtigt",
  notEligible: "Nicht berechtigt",
  special: "Sonderfall",
  question: "Weitere Angaben nötig",
  calculated: "Nach SBB-Regeln berechnet",
  thought: (n) => `Nachgedacht: ${n} s`,
  eligibleFor: "Sie haben Anspruch auf",
  eligibleGeneric: ["Sie haben ", "Anspruch", " auf eine Entschädigung"],
  noCompensation: "Es ist keine Entschädigung geschuldet",
  titles: {
    below_minimum: "Unter dem Minimum von CHF 5",
    deadline: "Die Frist ist abgelaufen",
    deadline_passed: "Die Frist ist abgelaufen",
    delay_too_short: "Die Verspätung beträgt weniger als 60 Minuten",
    transport_mode: "Dieses Verkehrsmittel ist nicht abgedeckt",
  },
  specialTitle: "Dieser Fall muss genauer angeschaut werden",
  nextStep: "Nächster Schritt: Entschädigung beantragen",
  nextStepBefore: "Tippen Sie unten auf ",
  nextStepAfter:
    ". Sie bestätigen Ihre Fahrt und Ihr Billett, wählen die Auszahlungsart und senden den Antrag ab.",
  submitBy: (date) => ` Reichen Sie ihn bis ${date} ein.`,
  delay: "VERSPÄTUNG",
  rate: "SATZ",
  submitByLabel: "FRIST BIS",
  minutes: "Min",
  openForm: "Online-Formular öffnen",
  sources: "Quellen",
  endChat: "Chat beenden",
};

const it: Labels = {
  locale: "it-CH",
  eligible: "Ammissibile",
  notEligible: "Non ammissibile",
  special: "Caso particolare",
  question: "Servono più informazioni",
  calculated: "Calcolato secondo le regole FFS",
  thought: (n) => `Ho riflettuto ${n} s`,
  eligibleFor: "Hai diritto a",
  eligibleGeneric: ["Hai ", "diritto", " a un indennizzo"],
  noCompensation: "Nessun indennizzo è dovuto",
  titles: {
    below_minimum: "Sotto il minimo di CHF 5",
    deadline: "Il termine per la richiesta è scaduto",
    deadline_passed: "Il termine per la richiesta è scaduto",
    delay_too_short: "Il ritardo è inferiore a 60 minuti",
    transport_mode: "Questo mezzo di trasporto non è coperto",
  },
  specialTitle: "Questo caso richiede un esame più attento",
  nextStep: "Prossimo passo: richiedi l’indennizzo",
  nextStepBefore: "Premi il pulsante ",
  nextStepAfter:
    " qui sotto. Confermerai il viaggio e il biglietto, sceglierai come essere pagato e invierai la richiesta.",
  submitBy: (date) => ` Invia entro il ${date}.`,
  delay: "RITARDO",
  rate: "TASSO",
  submitByLabel: "SCADENZA",
  minutes: "min",
  openForm: "Apri il modulo online",
  sources: "Fonti",
  endChat: "Termina la chat",
};

const ALL: Record<LanguageCode, Labels> = { en, fr, de, it };

const BY_NAME: Record<string, LanguageCode> = {
  english: "en",
  french: "fr",
  german: "de",
  italian: "it",
};

/** The labels for the language of an answer ("French", "German"...). English when it is unknown. */
export function labelsFor(language: string | null | undefined): Labels {
  return ALL[BY_NAME[String(language ?? "").toLowerCase()] ?? "en"];
}
