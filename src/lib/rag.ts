export interface TripDetails {
  origin: string | null;
  destination: string | null;
  travelDate: string | null; // ISO date, e.g. "2026-10-13"
  scheduledDeparture: string | null;
  delayMinutes: number | null;
  ticketType: string | null;
  ticketPrice: number | null;
}

export interface RagSource {
  id: string;
  title: string;
  document: string;
  url: string;
  section: string;
  excerpt: string;
}

/**
 * What the screen has to show:
 * - eligible: the documents give a right to compensation
 * - not_eligible: they say nothing is due (delay too short, deadline passed, under CHF 5, ...)
 * - special: the rules do not settle it (hotel, taxi, meals, a refund...): one label, sent to the online form
 * - question: the assistant needs more facts from the passenger
 */
export type AnswerStatus = "eligible" | "not_eligible" | "special" | "question";

export interface ChatAnswer {
  messageId: string;
  conversationId: string;
  status: AnswerStatus;
  language?: string | null; // "English", "French", "German", "Italian": the language of the answer
  eligible: boolean;
  compensationAmount: number | null; // null when there is no amount to show (e.g. a travelcard)
  currency: "CHF";
  summary: string;
  reason: string | null;
  percent: number | null;
  deadline: string | null; // ISO date
  formUrl: string | null;
  extractedTrip: TripDetails;
  sources: RagSource[];
  elapsedSeconds: number;
}

export interface RagRequest {
  message: string;
  customerId?: string;
  conversationId?: string;
}

export interface RagClient {
  ask(request: RagRequest): Promise<ChatAnswer>;
}

const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000";

/** The real assistant: the Python backend (backend/api.py). */
export const httpRagClient: RagClient = {
  async ask(request) {
    let response: Response;
    try {
      response = await fetch(`${API_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
    } catch {
      throw new Error(`The assistant is not reachable (${API_URL}). Is the backend running?`);
    }
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.detail ?? `The assistant answered with an error (${response.status}).`);
    }
    return (await response.json()) as ChatAnswer;
  },
};

/** Offline stand-in with fixed answers, used when VITE_RAG_MODE=mock (no backend needed). */
export const mockRagClient: RagClient = {
  async ask(request) {
    await new Promise((resolve) => window.setTimeout(resolve, 650));
    const delay = Number(request.message.match(/(\d+)\s*(?:minute|min)/i)?.[1] ?? 97);
    const [threshold, rate] = delay >= 120 ? [120, 50] : [60, 25];
    const sourceDocument = "Delays and cancellations in Switzerland: national passenger rights";
    const sourceUrl = "https://www.sbb.ch/en/help-and-contact/refunds-compensation/compensation.html";

    return {
      messageId: crypto.randomUUID(),
      conversationId: request.conversationId ?? crypto.randomUUID(),
      status: delay >= 60 ? "eligible" : "not_eligible",
      eligible: delay >= 60,
      compensationAmount: delay >= 120 ? 19.2 : 9.6,
      currency: "CHF",
      summary:
        delay >= 120
          ? `Your ${delay}-minute delay qualifies for 50% of your ticket price under Swiss passenger rights.`
          : `Your ${delay}-minute delay falls within the 25% compensation bracket. You can submit your claim within 30 days.`,
      reason: null,
      percent: delay >= 120 ? 50 : 25,
      deadline: "2026-11-12",
      formUrl: null,
      extractedTrip: {
        origin: "Geneva",
        destination: "Bern",
        travelDate: "2026-10-13",
        scheduledDeparture: "11:51",
        delayMinutes: delay,
        ticketType: /half fare/i.test(request.message) ? "Half Fare Travelcard" : "Single ticket",
        ticketPrice: 38.4,
      },
      sources: [
        {
          id: "sbb-passenger-rights-4.2",
          title: `${rate}% compensation after ${threshold} minutes`,
          document: sourceDocument,
          url: sourceUrl,
          section: "Compensation amounts",
          excerpt: `For a delay of ${threshold} minutes or more, you will receive ${rate}% of the ticket price in compensation.`,
        },
        {
          id: "sbb-passenger-rights-claim-deadline",
          title: "How to claim compensation",
          document: sourceDocument,
          url: sourceUrl,
          section: "How to claim compensation",
          excerpt: "If you are entitled to compensation, please complete the online claim form no later than 30 days after your journey.",
        },
      ],
      elapsedSeconds: 0.7,
    };
  },
};

/** The client the app uses: the backend by default, the mock with VITE_RAG_MODE=mock. */
export const ragClient: RagClient =
  import.meta.env.VITE_RAG_MODE === "mock" ? mockRagClient : httpRagClient;
