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
  dimmed,
}: {
  children: React.ReactNode;
  onClick: () => void;
  centered?: boolean;
  disabled?: boolean;
  dimmed?: boolean;
}) {
  return (
    <button
      className={`final-primary ${centered ? "centered" : ""} ${dimmed ? "dimmed" : ""}`}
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
  onSources: (answer: ChatAnswer) => void;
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
          <button onClick={() => onSources(answer)}>{L.sources}</button>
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
  dimmedAction,
}: {
  active: number;
  children: React.ReactNode;
  action: () => void;
  actionLabel: string;
  onBack?: () => void;
  onClose: () => void;
  disabled?: boolean;
  centeredAction?: boolean;
  dimmedAction?: boolean;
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
        <PrimaryButton centered={centeredAction} disabled={disabled} dimmed={dimmedAction} onClick={action}>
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

function SourceExcerpt({ text, rate }: { text: string; rate: number | null }) {
  const minutes = rate === 25 ? "60" : rate === 50 ? "120" : "(?:60|120)";
  const percent = rate === 25 || rate === 50 ? String(rate) : "(?:25|50)";
  const highlights = new RegExp(
    `((?:no later than |within |up to )?\\b(?:30|90)\\s+days?\\s+after\\s+(?:(?:your|the)\\s+)?(?:journey|trip|travel)\\b|\\b${minutes}[\\s-]+(?:minutes?|mins?)\\b(?:\\s+or\\s+more)?|\\b${percent}(?:\\s*%|\\s+per\\s*cent\\b))`,
    "gi",
  );
  return (
    <p className="source-highlight">
      {text.split(highlights).map((part, index) =>
        index % 2 ? (
          <mark className="rounded-sm bg-[#ffe39b] font-semibold text-[#352200]" key={index}>
            {part}
          </mark>
        ) : part,
      )}
    </p>
  );
}

function SourceModal({ answer, onClose }: { answer: ChatAnswer; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { sources, percent } = answer;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="source-overlay"
      aria-labelledby="source-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <section className="source-sheet">
        <div className="source-sheet-head">
          <div>
            <small>SOURCES USED FOR THIS ANSWER</small>
            <h2 id="source-title">{sources.length === 1 ? sources[0].document : "Passenger rights"}</h2>
          </div>
          <CloseButton onClick={onClose} />
        </div>
        {sources.map((source) => (
          <article key={source.id}>
            <h3>{source.section || source.title}</h3>
            {source.document !== (source.section || source.title) && <strong>{source.document}</strong>}
            {source.excerpt && <SourceExcerpt text={source.excerpt} rate={percent} />}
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
    </dialog>
  );
}

function TicketEntry({ photo, onPhoto }: { photo: File | null; onPhoto: (photo: File | null) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLButtonElement>(null);
  return (
    <>
      <div className="relative">
        <input className="final-field ticket-number" aria-label="Enter ticket number" placeholder="Enter Ticket Number" />
        <input
          ref={picker}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) onPhoto(file);
            event.currentTarget.value = "";
          }}
        />
        <button
          ref={camera}
          className="absolute inset-y-1 right-1 grid min-w-11 place-items-center rounded-xl text-[#e5e5e5] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
          type="button"
          aria-label={photo ? "Replace ticket or ID photo" : "Take a photo of your ticket or ID card"}
          onClick={() => picker.current?.click()}
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round">
            <path d="M5 6h3l1.5-2h5L16 6h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
        </button>
      </div>
      <div role="status">
        {photo && <p className="mt-2 text-sm text-[#bdbdbd]">Photo selected. It won’t be uploaded.</p>}
      </div>
      {photo && (
        <button
          type="button"
          className="min-h-11 rounded text-sm underline focus-visible:outline-2 focus-visible:outline-white"
          onClick={() => {
            onPhoto(null);
            camera.current?.focus();
          }}
        >
          Remove photo
        </button>
      )}
    </>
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
  const [openSources, setOpenSources] = useState<ChatAnswer | null>(null);
  const [method, setMethod] = useState<RefundMethod>("wallet");
  const [iban, setIban] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [consent, setConsent] = useState(false);
  const [consentNotice, setConsentNotice] = useState(false);
  const consentInput = useRef<HTMLInputElement>(null);
  const [ticketPhoto, setTicketPhoto] = useState<File | null>(null);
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
    setConsent(false);
    setConsentNotice(false);
    setTicketPhoto(null);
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
          We found a valid <u>Half Fare Travelcard</u>. Used a different ticket? Enter your ticket
          number or take a photo below.
        </p>
        <img
          className="swisspass"
          src="/assets/5637e.png"
          alt="Bianchi Matteo SwissPass"
          onError={(event) => { event.currentTarget.hidden = true; }}
        />
        <p className="swisspass-fallback text-sm text-[#bdbdbd]">SwissPass image unavailable.</p>
        <p className="or-label">or</p>
        <TicketEntry photo={ticketPhoto} onPhoto={setTicketPhoto} />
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
          if (!consent) {
            setConsentNotice(true);
            consentInput.current?.focus();
            return;
          }
          setTicketPhoto(null);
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
        dimmedAction={!consent}
        onBack={() => {
          setConsentNotice(false);
          navigate("payment");
        }}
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
            ref={consentInput}
            checked={consent}
            aria-describedby={consentNotice ? "consent-notice" : undefined}
            onChange={(event) => {
              setConsent(event.target.checked);
              setConsentNotice(false);
            }}
            type="checkbox"
          />
          <span>
            I hereby confirm that all the information given in this claim is true and complete.
          </span>
        </label>
        <div role="alert">
          {consentNotice && (
            <p id="consent-notice" className="mt-2 rounded-md border border-[#a94c4c] bg-[#381919] px-3 py-2 text-sm text-[#ffd0d0]">
              Select the confirmation checkbox before submitting your claim.
            </p>
          )}
        </div>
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
      {openSources && <SourceModal answer={openSources} onClose={() => setOpenSources(null)} />}
    </div>
  );
}
