import { FormEvent, useMemo, useState } from "react";
import { mockRagClient, type ChatAnswer, type TripDetails } from "./lib/rag";

type ClaimStep = "details" | "payment" | "review" | "submitted";
type PaymentMethod = "wallet" | "bank";

const exampleQuery =
  "My train from Geneva to Bern was delayed by 97 minutes. I travelled with a Half Fare Travelcard. Am I eligible for compensation?";

const initialTrip: TripDetails = {
  origin: "Geneva",
  destination: "Bern",
  travelDate: "2026-10-13",
  scheduledDeparture: "11:51",
  delayMinutes: 97,
  ticketType: "Half Fare Travelcard",
  ticketPrice: 22.4,
};

const stages = ["Disruption", "Submitted", "Pending review", "Resolved"];

function ArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M5 12h13M13 6l6 6-6 6" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

function ProgressTracker({ active = 1 }: { active?: number }) {
  return (
    <div className="tracker" aria-label={`Claim status: ${stages[active]}`}>
      {stages.map((stage, index) => (
        <div className={`tracker-step ${index <= active ? "is-complete" : ""}`} key={stage}>
          <span className="tracker-dot">{index < active ? "✓" : index + 1}</span>
          <span>{stage}</span>
        </div>
      ))}
    </div>
  );
}

function SourcePreview({ answer, onOpen }: { answer: ChatAnswer; onOpen: () => void }) {
  const source = answer.sources[0];
  return (
    <div className="source-wrap">
      <button className="source-chip" onClick={onOpen}>
        <span>01</span>
        {source.title}
      </button>
      <div className="source-hover" role="tooltip">
        <span className="eyebrow">Verified source</span>
        <strong>{source.document}</strong>
        <p>
          “For a delay of 60 minutes or more, you will receive <mark>25% of the ticket price</mark>{" "}
          in compensation.”
        </p>
        <small>Click to inspect the highlighted passage</small>
      </div>
    </div>
  );
}

function SourceModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section
        className="source-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="source-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <span className="eyebrow red">Source 01 · SBB passenger rights</span>
            <h2 id="source-title">Delays and cancellations in Switzerland</h2>
          </div>
          <button className="icon-button" aria-label="Close source" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="document-meta">
          <span>sbb.ch</span>
          <span>Updated 12 June 2025</span>
          <span>Section 4.2</span>
        </div>
        <article className="document">
          <h3>How much compensation can I receive?</h3>
          <p className="document-label">Single tickets</p>
          <p className="highlighted">
            For a delay of 60 minutes or more, you will receive 25% of the ticket price in
            compensation.
          </p>
          <p>
            For a delay of 120 minutes or more, you will receive 50% of the ticket price in
            compensation.
          </p>
          <p>Compensation amounts of under CHF 5 are not paid out.</p>
          <p className="document-label">Travelcards</p>
          <p>
            For a delay of 60 minutes or more, you will receive the pro rata daily value of your
            travelcard or at least CHF 5 in compensation.
          </p>
        </article>
      </section>
    </div>
  );
}

function ClaimPanel({
  trip,
  onClose,
  onSubmitted,
}: {
  trip: TripDetails;
  onClose: () => void;
  onSubmitted: (method: PaymentMethod) => void;
}) {
  const [step, setStep] = useState<ClaimStep>("details");
  const [method, setMethod] = useState<PaymentMethod>("wallet");
  const [iban, setIban] = useState("");
  const [consent, setConsent] = useState(false);

  const stepNumber = step === "details" ? 1 : step === "payment" ? 2 : step === "review" ? 3 : 4;

  return (
    <aside className="claim-panel" aria-label="Compensation claim">
      <header className="claim-head">
        <div>
          <span className="eyebrow red">Claim CS017747089</span>
          <h2>{step === "submitted" ? "Claim submitted" : "Compensation claim"}</h2>
        </div>
        <button className="icon-button" aria-label="Close claim panel" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>

      <div className="claim-progress" aria-label={`Step ${stepNumber} of 4`}>
        <span style={{ width: `${stepNumber * 25}%` }} />
      </div>
      <div className="step-labels">
        <span>Journey</span>
        <span>Payment</span>
        <span>Review</span>
        <span>Done</span>
      </div>

      {step === "details" && (
        <div className="panel-body">
          <span className="eyebrow">Step 1 of 4</span>
          <h3>Confirm your journey</h3>
          <p className="muted">We prefilled these details from your conversation.</p>
          <div className="route-card">
            <div className="route-line">
              <span>11:34</span>
              <strong>{trip.origin}</strong>
            </div>
            <div className="route-rail">
              <span />
            </div>
            <div className="route-line">
              <span>13:00</span>
              <strong>{trip.destination}</strong>
            </div>
            <div className="trip-meta">
              <span>13 Oct 2026</span>
              <span>{trip.delayMinutes} min delay</span>
              <span>{trip.ticketType}</span>
            </div>
          </div>
          <label className="field">
            <span>Passenger</span>
            <input defaultValue="Matteo Bianchi" />
          </label>
          <label className="field">
            <span>Email</span>
            <input defaultValue="matteo.bianchi@example.com" type="email" />
          </label>
          <button className="primary-button" onClick={() => setStep("payment")}>
            Continue to payment
            <ArrowIcon />
          </button>
        </div>
      )}

      {step === "payment" && (
        <div className="panel-body">
          <span className="eyebrow">Step 2 of 4</span>
          <h3>Choose how to receive CHF 5.60</h3>
          <div className="payment-options">
            <button
              className={`payment-card ${method === "wallet" ? "selected" : ""}`}
              onClick={() => setMethod("wallet")}
            >
              <span className="radio" />
              <span>
                <strong>SBB Wallet</strong>
                <small>Instant · ready to use on your next journey</small>
              </span>
              <b>Recommended</b>
            </button>
            <button
              className={`payment-card ${method === "bank" ? "selected" : ""}`}
              onClick={() => setMethod("bank")}
            >
              <span className="radio" />
              <span>
                <strong>Bank account</strong>
                <small>Usually arrives within 5–10 business days</small>
              </span>
            </button>
          </div>
          {method === "bank" && (
            <label className="field">
              <span>IBAN</span>
              <input
                value={iban}
                onChange={(event) => setIban(event.target.value)}
                placeholder="CH00 0000 0000 0000 0000 0"
              />
            </label>
          )}
          <button
            className="primary-button"
            disabled={method === "bank" && iban.trim().length < 10}
            onClick={() => setStep("review")}
          >
            Review claim
            <ArrowIcon />
          </button>
          <button className="text-button" onClick={() => setStep("details")}>
            Back
          </button>
        </div>
      )}

      {step === "review" && (
        <div className="panel-body">
          <span className="eyebrow">Step 3 of 4</span>
          <h3>Review and submit</h3>
          <dl className="review-list">
            <div>
              <dt>Journey</dt>
              <dd>
                {trip.origin} → {trip.destination}
              </dd>
            </div>
            <div>
              <dt>Delay</dt>
              <dd>{trip.delayMinutes} minutes</dd>
            </div>
            <div>
              <dt>Compensation</dt>
              <dd>CHF 5.60</dd>
            </div>
            <div>
              <dt>Refund to</dt>
              <dd>{method === "wallet" ? "SBB Wallet · instant" : "Bank · 5–10 business days"}</dd>
            </div>
          </dl>
          <label className="consent">
            <input
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              type="checkbox"
            />
            <span>I confirm that the information in this claim is true and complete.</span>
          </label>
          <button
            className="primary-button"
            disabled={!consent}
            onClick={() => {
              setStep("submitted");
              onSubmitted(method);
            }}
          >
            Submit claim
            <ArrowIcon />
          </button>
          <button className="text-button" onClick={() => setStep("payment")}>
            Back
          </button>
        </div>
      )}

      {step === "submitted" && (
        <div className="panel-body success-state">
          <img src="/assets/03c02.png" alt="" />
          <span className="eyebrow green">Submitted successfully</span>
          <h3>We’ve received your claim.</h3>
          <p>
            Your case <strong>CS017747089</strong> is now pending review. We sent confirmation to
            your email.
          </p>
          <ProgressTracker active={1} />
          <button className="primary-button" onClick={onClose}>
            View request
            <ArrowIcon />
          </button>
        </div>
      )}
    </aside>
  );
}

function RequestsView({ hasNewClaim }: { hasNewClaim: boolean }) {
  return (
    <main className="requests-view">
      <header className="page-title">
        <div>
          <span className="eyebrow red">My account</span>
          <h1>Travel disruption requests</h1>
          <p>Track compensation, cancellations, and support cases in one place.</p>
        </div>
        <button className="outline-button">Filter requests</button>
      </header>
      <section className="request-summary">
        <div>
          <span>Open requests</span>
          <strong>{hasNewClaim ? "2" : "1"}</strong>
        </div>
        <div>
          <span>Resolved this year</span>
          <strong>4</strong>
        </div>
        <div>
          <span>Total compensated</span>
          <strong>CHF 62.40</strong>
        </div>
      </section>
      {hasNewClaim && (
        <article className="request-card featured">
          <header>
            <div>
              <span className="status pending">Pending review</span>
              <h2>Geneva → Bern</h2>
              <p>13 Oct 2026 · 97 minute delay · IC 1</p>
            </div>
            <div className="request-amount">
              <strong>CHF 5.60</strong>
              <span>CS017747089</span>
            </div>
          </header>
          <ProgressTracker active={1} />
        </article>
      )}
      <article className="request-card">
        <header>
          <div>
            <span className="status resolved">Resolved</span>
            <h2>Basel SBB → Zürich HB</h2>
            <p>02 Aug 2026 · Cancelled connection · IC 3</p>
          </div>
          <div className="request-amount">
            <strong>CHF 28.40</strong>
            <span>CS016834092</span>
          </div>
        </header>
        <ProgressTracker active={3} />
      </article>
      <article className="request-card">
        <header>
          <div>
            <span className="status resolved">Resolved</span>
            <h2>Lausanne → Genève</h2>
            <p>16 Mar 2026 · 123 minute delay · IR 90</p>
          </div>
          <div className="request-amount">
            <strong>CHF 28.40</strong>
            <span>CS015920741</span>
          </div>
        </header>
        <ProgressTracker active={3} />
      </article>
    </main>
  );
}

export default function App() {
  const [tab, setTab] = useState<"assistant" | "requests">("assistant");
  const [query, setQuery] = useState("");
  const [trip, setTrip] = useState<TripDetails>(initialTrip);
  const [answer, setAnswer] = useState<ChatAnswer | null>(null);
  const [loading, setLoading] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [hasNewClaim, setHasNewClaim] = useState(false);

  const compensation = useMemo(() => answer?.compensationAmount ?? 5.6, [answer]);

  async function submitQuery(event?: FormEvent, suggestion?: string) {
    event?.preventDefault();
    const message = suggestion ?? query;
    if (!message.trim()) return;
    setQuery(message);
    setLoading(true);
    const response = await mockRagClient.ask({ message, customerId: "demo-customer-01" });
    setTrip(response.extractedTrip);
    setAnswer(response);
    setLoading(false);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setTab("assistant")} aria-label="SBB home">
          <span className="sbb-mark">SBB CFF FFS</span>
          <span className="brand-divider" />
          <span>Disruption assistant</span>
        </button>
        <nav aria-label="Main navigation">
          <button
            className={tab === "assistant" ? "active" : ""}
            onClick={() => setTab("assistant")}
          >
            Assistant
          </button>
          <button className={tab === "requests" ? "active" : ""} onClick={() => setTab("requests")}>
            My requests
            {hasNewClaim && <span className="nav-badge">1</span>}
          </button>
        </nav>
        <button className="profile-button">
          <span>MB</span>
          <span className="profile-copy">
            <strong>Matteo Bianchi</strong>
            <small>Half Fare Travelcard</small>
          </span>
        </button>
      </header>

      {tab === "requests" ? (
        <RequestsView hasNewClaim={hasNewClaim} />
      ) : (
        <main className="assistant-layout">
          <aside className="context-rail">
            <span className="eyebrow red">SBB Assistant</span>
            <h1>Travel plans change. We’ll help make it right.</h1>
            <p>
              Get a clear eligibility answer, understand the source, and submit a claim without
              starting over.
            </p>
            <div className="rail-card">
              <span className="rail-index">01</span>
              <div>
                <strong>Ask naturally</strong>
                <p>Share your journey and delay in your own words.</p>
              </div>
            </div>
            <div className="rail-card">
              <span className="rail-index">02</span>
              <div>
                <strong>Check the evidence</strong>
                <p>Every answer links back to an SBB passenger rights source.</p>
              </div>
            </div>
            <div className="privacy-note">
              <span>Secure session</span>
              <p>Your personal and payment details are encrypted and only used for your claim.</p>
            </div>
          </aside>

          <section className="chat-card" aria-label="SBB disruption assistant">
            <header className="chat-head">
              <div className="assistant-avatar">S</div>
              <div>
                <strong>SBB Assistant</strong>
                <span>
                  <i /> Online · verified sources
                </span>
              </div>
              <button className="more-button" aria-label="More options">
                ···
              </button>
            </header>

            <div className="chat-body" aria-live="polite">
              <div className="date-separator">Today, 10:29</div>
              <div className="assistant-message">
                <span className="message-label">SBB Assistant</span>
                <p>
                  Hello Matteo. Tell me what happened on your journey, including the route and
                  delay. I’ll check your compensation rights.
                </p>
                {!answer && (
                  <button
                    className="suggestion"
                    onClick={() => submitQuery(undefined, exampleQuery)}
                  >
                    Check my 97-minute Geneva–Bern delay
                  </button>
                )}
              </div>

              {(answer || loading) && (
                <>
                  <div className="user-message">{query}</div>
                  {loading ? (
                    <div className="assistant-message typing">
                      <span />
                      <span />
                      <span />
                    </div>
                  ) : (
                    answer && (
                      <div className="assistant-message answer-message">
                        <span className="message-label">Eligibility result</span>
                        <div className="result-head">
                          <span className="eligible-pill">Eligible</span>
                          <span>High confidence</span>
                        </div>
                        <h2>
                          You’re eligible for <strong>CHF {compensation.toFixed(2)}</strong>
                        </h2>
                        <p>{answer.summary}</p>
                        <div className="metrics">
                          <div>
                            <span>Delay</span>
                            <strong>{trip.delayMinutes} min</strong>
                          </div>
                          <div>
                            <span>Rate</span>
                            <strong>25%</strong>
                          </div>
                          <div>
                            <span>Submit by</span>
                            <strong>12 Nov</strong>
                          </div>
                        </div>
                        <SourcePreview answer={answer} onOpen={() => setSourceOpen(true)} />
                        <button className="claim-button" onClick={() => setClaimOpen(true)}>
                          Start compensation claim
                          <ArrowIcon />
                        </button>
                      </div>
                    )
                  )}
                </>
              )}
            </div>

            <form className="composer" onSubmit={submitQuery}>
              <label>
                <span className="sr-only">Ask about your disruption</span>
                <textarea
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Describe your journey disruption..."
                  rows={1}
                />
              </label>
              <button type="submit" disabled={!query.trim() || loading} aria-label="Send message">
                <ArrowIcon />
              </button>
            </form>
            <p className="disclaimer">
              AI-generated guidance based on verified SBB sources. Please review details before
              submitting.
            </p>
          </section>
        </main>
      )}

      {sourceOpen && <SourceModal onClose={() => setSourceOpen(false)} />}
      {claimOpen && (
        <div className="claim-backdrop" onMouseDown={() => setClaimOpen(false)}>
          <div onMouseDown={(event) => event.stopPropagation()}>
            <ClaimPanel
              trip={trip}
              onClose={() => {
                setClaimOpen(false);
                if (hasNewClaim) setTab("requests");
              }}
              onSubmitted={() => setHasNewClaim(true)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
