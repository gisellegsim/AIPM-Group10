import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ragClient, type ChatAnswer, type RagSource, type TripDetails } from "./lib/rag";
import { labelsFor } from "./lib/labels";

type Screen =
  | "home"
  | "describe"
  | "answer"
  | "journey"
  | "ticket"
  | "payment"
  | "review"
  | "success"
  | "history";
type RefundMethod = "wallet" | "bank";

const exampleQuery =
  "My train from Geneva to Bern was delayed by 98 minutes today. I travelled with a half fare ticket, am I eligible for compensation?";
const steps = ["Journey", "Ticket", "Payment", "Done"];

type Turn = { query: string; answer: ChatAnswer | null; error?: string };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseIsoDate(value: string | null | undefined) {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/** "13.10.2026" */
function dottedDate(value: string | null | undefined) {
  const date = parseIsoDate(value);
  if (!date) return "Not specified";
  return `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.${date.getFullYear()}`;
}

/** "Tuesday 13.10.2026" */
function longDate(value: string | null | undefined) {
  const date = parseIsoDate(value);
  return date ? `${WEEKDAYS[date.getDay()]} ${dottedDate(value)}` : "Date not specified";
}

/** "29 Dec" */
function shortDate(value: string | null | undefined, locale?: string) {
  const date = parseIsoDate(value);
  if (!date) return "—";
  return locale ? date.toLocaleDateString(locale, { day: "numeric", month: "short" }) : `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

function newCaseId() {
  return `CS${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
}

const noTrip: TripDetails = {
  origin: null,
  destination: null,
  travelDate: null,
  scheduledDeparture: null,
  delayMinutes: null,
  ticketType: null,
  ticketPrice: null,
};

/** The model writes plain paragraphs with **bold**: show them without any HTML injection. */
function RichText({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/\n\s*\n/)
        .filter((block) => block.trim())
        .map((block, index) => (
          <p className="answer-copy" key={index}>
            {block
              .split("\n")
              .map((line) => line.replace(/^\s*[-*]\s+/, "• "))
              .map((line, lineIndex) => (
                <span className="answer-line" key={lineIndex}>
                  {line.split(/\*\*([^*]+)\*\*/g).map((part, partIndex) =>
                    partIndex % 2 ? <strong key={partIndex}>{part}</strong> : part.replace(/\*/g, ""),
                  )}
                </span>
              ))}
          </p>
        ))}
    </>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="final-close" aria-label="Close" onClick={onClick}>
      <span className="final-close-icon">
        <img src="/assets/547b3.svg" alt="" />
      </span>
    </button>
  );
}

function CompassFooter() {
  return (
    <div className="compass-footer">
      <span>Powered by</span>
      <img src="/assets/e80f0.svg" alt="Compass8" />
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  centered,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  centered?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      className={`final-primary ${centered ? "centered" : ""}`}
      disabled={disabled}
      onClick={onClick}
    >
      <span>{children}</span>
      {!centered && <img src="/assets/11460.svg" alt="" />}
    </button>
  );
}

function AnswerView({
  answer,
  canClaim,
  onSources,
  onEnd,
}: {
  answer: ChatAnswer;
  canClaim: boolean;
  onSources: (sources: RagSource[]) => void;
  onEnd: () => void;
}) {
  const L = labelsFor(answer.language);
  const trip = answer.extractedTrip;
  const metrics: [string, string][] = [];
  if (trip.delayMinutes !== null && answer.status !== "special") metrics.push([L.delay, `${Math.round(trip.delayMinutes)} ${L.minutes}`]);
  if (answer.status === "eligible") {
    if (answer.percent !== null) metrics.push([L.rate, `${answer.percent}%`]);
    if (answer.deadline) metrics.push([L.submitByLabel, shortDate(answer.deadline, L.locale)]);
  }
  const statusLabel = {
    eligible: L.eligible,
    not_eligible: L.notEligible,
    special: L.special,
    question: L.question,
  }[answer.status];

  let title: React.ReactNode = null;
  if (answer.status === "eligible") {
    title =
      answer.compensationAmount !== null ? (
        <>
          {L.eligibleFor} <strong>CHF {answer.compensationAmount.toFixed(2)}</strong>
        </>
      ) : (
        <>
          {L.eligibleGeneric[0]}
          <strong>{L.eligibleGeneric[1]}</strong>
          {L.eligibleGeneric[2]}
        </>
      );
  } else if (answer.status === "not_eligible") {
    title = <>{L.titles[answer.reason ?? ""] ?? L.noCompensation}</>;
  } else if (answer.status === "special") {
    title = <>{L.specialTitle}</>;
  }

  return (
    <div className="generated-answer">
      <p className="thinking">{L.thought(Math.max(1, Math.round(answer.elapsedSeconds)))}</p>
      <div className={`answer-status ${answer.status.replace("_", "-")}`}>
        <span>{statusLabel}</span>
        {answer.status === "eligible" && <small>{L.calculated}</small>}
      </div>
      {title && <h1>{title}</h1>}
      <div className={answer.status === "question" ? "answer-question" : undefined}>
        <RichText text={answer.summary} />
      </div>
      {answer.status === "eligible" && canClaim && (
        <div className="claim-next">
          <strong>{L.nextStep}</strong>
          <p>
            {L.nextStepBefore}
            <b>Claim</b>
            {L.nextStepAfter}
            {answer.deadline && L.submitBy(shortDate(answer.deadline, L.locale))}
          </p>
        </div>
      )}
      {metrics.length > 0 && (
        <dl className="answer-metrics">
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="answer-links">
        {answer.formUrl && (
          <a className="form-link" href={answer.formUrl} target="_blank" rel="noreferrer">
            {L.openForm}
          </a>
        )}
        {answer.sources.length > 0 && (
          <button onClick={() => onSources(answer.sources)}>{L.sources}</button>
        )}
        <button onClick={onEnd}>{L.endChat}</button>
      </div>
    </div>
  );
}

function Header({
  title = "Compensation Claim",
  onClose,
}: {
  title?: string;
  onClose: () => void;
}) {
  return (
    <header className="final-header">
      <p>
        <strong>SBB</strong> {title}
      </p>
      <CloseButton onClick={onClose} />
    </header>
  );
}

function Composer({
  value,
  onChange,
  onSubmit,
  claim,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  claim?: () => void;
}) {
  return (
    <div className={`final-composer-row ${claim ? "with-claim" : ""}`}>
      <form
        className="final-composer"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <input
          aria-label="Enter a message"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Enter a message..."
        />
        <button type="submit" aria-label="Send message" disabled={!value.trim()}>
          <span>→</span>
        </button>
      </form>
      {claim && (
        <button className="claim-cta" onClick={claim}>
          Claim
        </button>
      )}
    </div>
  );
}

function ClaimProgress({ active }: { active: number }) {
  return (
    <div className="claim-progress-final">
      <div className="segments">
        {steps.map((step, index) => (
          <span className={index <= active ? "active" : ""} key={step} />
        ))}
      </div>
      <div className="segment-labels">
        {steps.map((step) => (
          <span key={step}>{step}</span>
        ))}
      </div>
    </div>
  );
}

function ClaimShell({
  active,
  children,
  action,
  actionLabel,
  onBack,
  onClose,
  disabled,
  centeredAction,
}: {
  active: number;
  children: React.ReactNode;
  action: () => void;
  actionLabel: string;
  onBack?: () => void;
  onClose: () => void;
  disabled?: boolean;
  centeredAction?: boolean;
}) {
  return (
    <div className="final-screen claim-screen">
      <Header onClose={onClose} />
      <ClaimProgress active={active} />
      <main className="claim-content">{children}</main>
      {onBack && (
        <button className="back-link" onClick={onBack}>
          Back
        </button>
      )}
      <div className="claim-bottom">
        <PrimaryButton centered={centeredAction} disabled={disabled} onClick={action}>
          {actionLabel}
        </PrimaryButton>
        <CompassFooter />
      </div>
    </div>
  );
}

function StepHeading({ step, children }: { step: number; children: React.ReactNode }) {
  return (
    <>
      <p className="step-kicker">STEP {step} OF 4</p>
      <h1 className="step-heading">{children}</h1>
    </>
  );
}

function StatusTrack() {
  return (
    <div className="status-track">
      {["Submitted", "Review", "Payment", "Closed"].map((label, index) => (
        <div className={index < 2 ? "done" : ""} key={label}>
          <span />
          <small>{label}</small>
        </div>
      ))}
    </div>
  );
}

function SourceModal({ sources, onClose }: { sources: RagSource[]; onClose: () => void }) {
  return (
    <div className="source-overlay" onMouseDown={onClose}>
      <section
        className="source-sheet"
        aria-modal="true"
        role="dialog"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="source-sheet-head">
          <div>
            <small>SOURCES USED FOR THIS ANSWER</small>
            <h2>{sources.length === 1 ? sources[0].document : "Passenger rights"}</h2>
          </div>
          <CloseButton onClick={onClose} />
        </div>
        {sources.map((source) => (
          <article key={source.id}>
            <h3>{source.section || source.title}</h3>
            {source.document !== (source.section || source.title) && <strong>{source.document}</strong>}
            {source.excerpt && <p className="source-highlight">{source.excerpt}</p>}
            {source.url && (
              <p>
                <a className="source-link" href={source.url} target="_blank" rel="noreferrer">
                  Open the source page
                </a>
              </p>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}

function HistoryCard({
  status,
  caseId,
  route,
  detail,
  amount,
  featured,
  rejected,
}: {
  status: string;
  caseId: string;
  route: string;
  detail: string;
  amount: string;
  featured?: boolean;
  rejected?: boolean;
}) {
  return (
    <article className={`history-card ${featured ? "featured" : ""} ${rejected ? "rejected" : ""}`}>
      <div className="history-top">
        <span className={`history-status ${status.toLowerCase()}`}>{status}</span>
        <button>{caseId}</button>
      </div>
      <div className="history-main">
        <div>
          <h2>{route}</h2>
          <p>{detail}</p>
        </div>
        <strong>{amount}</strong>
      </div>
      {featured && <StatusTrack />}
    </article>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [query, setQuery] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(false);
  const conversationId = useRef<string>(crypto.randomUUID());
  // the claim the passenger submitted, kept for the claim history after the chat is closed
  const [submitted, setSubmitted] = useState({
    caseId: "CS017747089",
    route: "Geneva → Bern",
    detail: "13.10.2026 • 97 min delay • IR 90",
    amount: "CHF 9.60",
  });
  const [openSources, setOpenSources] = useState<RagSource[] | null>(null);
  const [method, setMethod] = useState<RefundMethod>("wallet");
  const [iban, setIban] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [consent, setConsent] = useState(false);
  const [journeyPicker, setJourneyPicker] = useState(false);
  const lastTurnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (turns.length === 0) return;

    const frame = window.requestAnimationFrame(() => {
      lastTurnRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [turns.length, loading]);

  function navigate(next: Screen) {
    const page = document as Document & {
      startViewTransition?: (update: () => void) => void;
    };
    const updateScreen = () => {
      flushSync(() => setScreen(next));
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    };

    if (page.startViewTransition) {
      page.startViewTransition(updateScreen);
    } else {
      updateScreen();
    }
  }

  const goHome = () => {
    navigate("home");
    setJourneyPicker(false);
    setLoading(false);
    setTurns([]);
    setQuery("");
    conversationId.current = crypto.randomUUID(); // a new chat starts a new conversation
  };

  async function sendMessage(message = query) {
    const text = message.trim();
    if (!text || loading) return;
    setQuery("");
    setLoading(true);
    setTurns((previous) => [...previous, { query: text, answer: null }]);
    let finished: Turn;
    try {
      const response = await ragClient.ask({
        message: text,
        customerId: "demo-customer-01",
        conversationId: conversationId.current,
      });
      conversationId.current = response.conversationId ?? conversationId.current;
      finished = { query: text, answer: response };
    } catch (error) {
      finished = {
        query: text,
        answer: null,
        error: error instanceof Error ? error.message : "Something went wrong.",
      };
    }
    setTurns((previous) => [...previous.slice(0, -1), finished]);
    setLoading(false);
  }

  // The claim steps use the last answer that gave a right to compensation.
  const claimAnswer = [...turns].reverse().find((turn) => turn.answer?.status === "eligible")?.answer ?? null;
  const trip = claimAnswer?.extractedTrip ?? noTrip;
  const compensation = claimAnswer?.compensationAmount ?? null;
  const compensationLabel = compensation !== null ? `CHF ${compensation.toFixed(2)}` : "your compensation";
  const routeLabel = `${trip.origin ?? "Departure"} → ${trip.destination ?? "Destination"}`;
  const delayLabel = trip.delayMinutes !== null ? `${Math.round(trip.delayMinutes)} min delay` : "Delay not specified";
  const lastAnswer = turns[turns.length - 1]?.answer ?? null;

  if (screen === "history") {
    return (
      <div className="history-page" key={screen}>
        <header className="history-header">
          <button aria-label="Back to chat" onClick={goHome}>
            ‹
          </button>
          <h1>Claim history</h1>
          <span>↔</span>
        </header>
        <main className="history-body">
          <section className="account-card">
            <div className="account-icon">○</div>
            <div>
              <strong>Bianchi Matteo</strong>
              <span>Bianccimatteo21@gmail.com</span>
            </div>
          </section>
          <HistoryCard
            featured
            status="Reviewing"
            caseId={submitted.caseId}
            route={submitted.route}
            detail={submitted.detail}
            amount={submitted.amount}
          />
          <HistoryCard
            status="Resolved"
            caseId="CS014548982"
            route="Basel SBB → Zürich HB"
            detail="02.08.2026 • Cancelled • IC 3"
            amount="CHF 28.40"
          />
          <HistoryCard
            status="Resolved"
            caseId="CS011548233"
            route="Lausanne → Morges"
            detail="16.03.2026 • 53 min delay • R8"
            amount="CHF 7.40"
          />
          <HistoryCard
            rejected
            status="Rejected"
            caseId="CS010511234"
            route="Lausanne → Bern"
            detail="02.02.2026 • 22 min delay • IR 15"
            amount="CHF 2.40"
          />
          <CompassFooter />
        </main>
      </div>
    );
  }

  if (screen === "journey") {
    return (
      <ClaimShell
        key={screen}
        active={0}
        action={() => navigate("ticket")}
        actionLabel="Select your Ticket"
        onClose={goHome}
      >
        <StepHeading step={1}>
          Confirm your <strong>Journey</strong>
        </StepHeading>
        <p className="step-description">We prefilled these details from our conversation.</p>
        <button className="journey-card" onClick={() => setJourneyPicker(true)}>
          <span className="route-dots">
            <i />
            <i />
          </span>
          <span className="route-copy">
            <span>
              {trip.origin ?? "Departure"} {trip.scheduledDeparture && <b>{trip.scheduledDeparture}</b>}
            </span>
            <span>{trip.destination ?? "Destination"}</span>
            <small>
              {longDate(trip.travelDate)} | {delayLabel}
            </small>
          </span>
        </button>
        <label className="field-label">Passenger</label>
        <div className="final-field strong">Bianchi Matteo</div>
        <button className="add-more">Add more</button>
        {journeyPicker && (
          <div className="journey-picker">
            <div className="picker-bar">
              <button onClick={() => setJourneyPicker(false)}>‹</button>
              <span>Compensation Claim</span>
              <b>↔</b>
            </div>
            <div className="picker-route">
              <strong>{trip.origin ?? "Departure"}</strong>
              <strong>{trip.destination ?? "Destination"}</strong>
              <span>{longDate(trip.travelDate)}</span>
            </div>
            {[
              ["RE33", "Direction Martigny", "11:38", "14:08", "On time"],
              ["IR 15", "Direction Luzern", "11:54", "13:56", "3 min delay"],
              ["IR 90", "Direction Brig", trip.scheduledDeparture ?? "12:05", "15:47", delayLabel],
              ["RE33", "Direction Martigny", "11:38", "14:08", "On time"],
            ].map((item, index) => (
              <button
                className={`connection-card ${index === 2 ? "selected" : ""}`}
                key={`${item[0]}-${index}`}
                onClick={() => setJourneyPicker(false)}
              >
                <span>
                  <strong>{item[0]}</strong> {item[1]}
                </span>
                <div>
                  <b>{item[2]}</b>
                  <i />
                  <b>{item[3]}</b>
                </div>
                <small>Pl. {index === 2 ? "4" : "3"}</small>
                <small>{item[4]}</small>
              </button>
            ))}
          </div>
        )}
      </ClaimShell>
    );
  }

  if (screen === "ticket") {
    return (
      <ClaimShell
        key={screen}
        active={1}
        action={() => navigate("payment")}
        actionLabel="Continue to Payment"
        onBack={() => navigate("journey")}
        onClose={goHome}
      >
        <StepHeading step={2}>
          Confirm your <strong>Ticket</strong>
        </StepHeading>
        <p className="step-description ticket-copy">
          We found a valid <u>Half Fare Travelcard</u>. Used a different ticket? Upload your ticket
          details below.
        </p>
        <img className="swisspass" src="/assets/5637e.png" alt="Bianchi Matteo SwissPass" />
        <p className="or-label">or</p>
        <input className="final-field" placeholder="Enter Ticket Number" />
      </ClaimShell>
    );
  }

  if (screen === "payment") {
    return (
      <ClaimShell
        key={screen}
        active={2}
        action={() => navigate("review")}
        actionLabel="Finalize"
        disabled={method === "bank" && (iban.trim().length < 10 || !accountHolder.trim())}
        onBack={() => navigate("ticket")}
        onClose={goHome}
      >
        <StepHeading step={3}>
          Choose how to receive {compensation !== null ? "your " : ""}
          <strong>{compensationLabel}</strong>
        </StepHeading>
        <div className="refund-options">
          <button
            className={`refund-card ${method === "wallet" ? "selected" : ""}`}
            onClick={() => setMethod("wallet")}
          >
            <i />
            <span>
              <strong>SBB Wallet</strong>
              <small>Instant • Ready to use on your next journey</small>
            </span>
            <em>RECOMMENDED</em>
          </button>
          <button
            className={`refund-card ${method === "bank" ? "selected" : ""}`}
            onClick={() => setMethod("bank")}
          >
            <i />
            <span>
              <strong>Bank Account</strong>
              <small>Arrives within 7-10 business days</small>
            </span>
          </button>
        </div>
        {method === "wallet" ? (
          <p className="wallet-note">You can withdraw funds from your SBB wallet at any time.</p>
        ) : (
          <div className="bank-fields">
            <input
              className="final-field"
              value={iban}
              onChange={(event) => setIban(event.target.value)}
              placeholder="IBAN*"
            />
            <input
              className="final-field"
              value={accountHolder}
              onChange={(event) => setAccountHolder(event.target.value)}
              placeholder="Account Holder"
            />
          </div>
        )}
      </ClaimShell>
    );
  }

  if (screen === "review") {
    const values = [
      ["Journey", routeLabel],
      ["Passenger", "Bianchi Matteo"],
      ["Travel Date", dottedDate(trip.travelDate)],
      ["Delay", trip.delayMinutes !== null ? `${Math.round(trip.delayMinutes)} minutes` : "Not specified"],
      ["Compensation", compensation !== null ? `CHF ${compensation.toFixed(2)}` : "Calculated by SBB"],
      ["Refund to", method === "wallet" ? "SBB Wallet" : "Bank Account"],
    ];
    return (
      <ClaimShell
        key={screen}
        active={3}
        action={() => {
          setSubmitted({
            caseId: newCaseId(),
            route: routeLabel,
            detail: `${dottedDate(trip.travelDate)} • ${delayLabel}`,
            amount: compensation !== null ? `CHF ${compensation.toFixed(2)}` : "Pending",
          });
          navigate("success");
        }}
        actionLabel="Submit Claim"
        centeredAction
        disabled={!consent}
        onBack={() => navigate("payment")}
        onClose={goHome}
      >
        <StepHeading step={4}>
          Review and <strong>Submit</strong>
        </StepHeading>
        <dl className="review-final">
          {values.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <label className="final-consent">
          <input
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            type="checkbox"
          />
          <span>
            I hereby confirm that all the information given in this claim is true and complete.
          </span>
        </label>
      </ClaimShell>
    );
  }

  if (screen === "success") {
    return (
      <div className="final-screen success-screen" key={screen}>
        <Header onClose={goHome} />
        <main>
          <img className="success-badge" src="/assets/86c81.png" alt="" />
          <span className="success-pill">SUBMITTED SUCCESSFULLY</span>
          <h1>
            We have received
            <br />
            your claim.
          </h1>
          <p>
            Your case <u>{submitted.caseId}</u> is now pending review.
            <br />
            We sent confirmation to your email.
          </p>
          <StatusTrack />
        </main>
        <div className="success-bottom">
          <PrimaryButton onClick={() => navigate("history")}>Go to account</PrimaryButton>
          <CompassFooter />
        </div>
      </div>
    );
  }

  return (
    <div className="final-screen chat-screen" key={screen}>
      <Header title={screen === "home" ? "Chat" : "Compensation Claim"} onClose={goHome} />

      {screen === "home" && (
        <main className="welcome-content">
          <h1>
            Hello, here's your
            <br />
            digital assistant.
          </h1>
          <p>
            I answer any questions you have about SBB. My answers come from verified sources, but
            are generated using artificial intelligence.
          </p>
          <p>How can I help you?</p>
          <div className="welcome-chips">
            <button>Information on data protection</button>
            <button>Terms of use</button>
            <button onClick={() => navigate("describe")}>Compensation Claim</button>
          </div>
        </main>
      )}

      {screen === "describe" && (
        <main className="describe-content">
          <h1>
            Tell us what
            <br />
            happened.
          </h1>
          <p>
            We're sorry for the disruption.
            <br />
            Tell us what happened in your own words.
          </p>
          <button
            className="example-link"
            onClick={() => {
              setQuery(exampleQuery);
              void sendMessage(exampleQuery);
            }}
          >
            Use example journey
          </button>
        </main>
      )}

      {screen !== "home" && turns.length > 0 && (
        <main className="answer-content inline-answer" aria-live="polite">
          {turns.map((turn, index) => (
            <div
              className="turn"
              key={index}
              ref={index === turns.length - 1 ? lastTurnRef : undefined}
            >
              <div className="query-bubble">{turn.query}</div>
              {turn.error ? (
                <div className="generated-answer">
                  <div className="answer-status not-eligible">
                    <span>Something went wrong</span>
                  </div>
                  <p className="answer-copy">{turn.error}</p>
                </div>
              ) : turn.answer ? (
                <AnswerView
                  answer={turn.answer}
                  canClaim={index === turns.length - 1}
                  onSources={setOpenSources}
                  onEnd={goHome}
                />
              ) : (
                <div className="generation-status" role="status">
                  <span className="generation-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <p>Checking verified sources...</p>
                </div>
              )}
            </div>
          ))}
        </main>
      )}

      <div className="chat-bottom">
        <Composer
          claim={lastAnswer?.status === "eligible" && !loading ? () => navigate("journey") : undefined}
          value={query}
          onChange={setQuery}
          onSubmit={() => {
            if (screen === "home") navigate("describe");
            else void sendMessage();
          }}
        />
        {screen !== "home" && <CompassFooter />}
      </div>
      {openSources && <SourceModal sources={openSources} onClose={() => setOpenSources(null)} />}
    </div>
  );
}
