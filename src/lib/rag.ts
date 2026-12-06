export interface TripDetails {
  origin: string;
  destination: string;
  travelDate: string;
  scheduledDeparture: string;
  delayMinutes: number;
  ticketType: string;
  ticketPrice: number;
}

export interface RagSource {
  id: string;
  title: string;
  document: string;
  url: string;
  section: string;
  excerpt: string;
}

export interface ChatAnswer {
  messageId: string;
  eligible: boolean;
  compensationAmount: number;
  currency: "CHF";
  summary: string;
  extractedTrip: TripDetails;
  sources: RagSource[];
}

export interface RagRequest {
  message: string;
  customerId?: string;
  conversationId?: string;
}

export interface RagClient {
  ask(request: RagRequest): Promise<ChatAnswer>;
}

/**
 * Swap this object for an HTTP-backed RagClient when the retrieval service is ready.
 * The UI only consumes the typed answer contract above, so prompt and model changes
 * remain isolated from presentation and claim state.
 */
export const mockRagClient: RagClient = {
  async ask(request) {
    await new Promise((resolve) => window.setTimeout(resolve, 650));
    const delay = Number(request.message.match(/(\d+)\s*(?:minute|min)/i)?.[1] ?? 97);

    return {
      messageId: crypto.randomUUID(),
      eligible: delay >= 60,
      compensationAmount: delay >= 120 ? 19.2 : 9.6,
      currency: "CHF",
      summary:
        delay >= 120
          ? `Your ${delay}-minute delay qualifies for 50% of your ticket price under Swiss passenger rights.`
          : `Your ${delay}-minute delay falls within the 25% compensation bracket. You can submit your claim within 30 days.`,
      extractedTrip: {
        origin: /geneva/i.test(request.message) ? "Geneva" : "Geneva",
        destination: /bern/i.test(request.message) ? "Bern" : "Bern",
        travelDate: "2026-10-13",
        scheduledDeparture: "11:51",
        delayMinutes: delay,
        ticketType: /half fare/i.test(request.message) ? "Half Fare Travelcard" : "Single ticket",
        ticketPrice: 38.4,
      },
      sources: [
        {
          id: "sbb-passenger-rights-4.2",
          title: "25% compensation after 60 minutes",
          document: "Delays and cancellations in Switzerland: national passenger rights",
          url: "https://www.sbb.ch/en/help-and-contact/refunds-compensation/compensation.html",
          section: "How much compensation can I receive?",
          excerpt:
            "For a delay of 60 minutes or more, you will receive 25% of the ticket price in compensation.",
        },
      ],
    };
  },
};
