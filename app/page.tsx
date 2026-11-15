"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  abandonSessionAction,
  getResumableSessionAction,
  recordAnswerAction,
  startSessionAction,
} from "@/app/actions/interview";
import { AccountBar } from "@/components/account";
import { Logo } from "@/components/logo";
import { InterviewReport, pad, ScoreRow } from "@/components/report";
import { Splash } from "@/components/splash";
import type {
  ProbeRef,
  QuestionSource,
  Report,
  ResumableSession,
  Turn,
} from "@/lib/interview";
import {
  DEFAULT_PINPOINT_TAKES,
  MAX_PINPOINT_TAKES,
  MIN_PINPOINT_TAKES,
  MODES,
  READ_SECONDS,
  scoresEachAnswer,
  type Mode,
} from "@/lib/modes";
import { MAX_SCORE, totalScore } from "@/lib/rubric";
import { ensureSession } from "@/lib/supabase/guest";

type Probe = ProbeRef;
type Stage = "setup" | "interview" | "complete";

const DEFAULT_QUESTIONS = 5;
const MIN_QUESTIONS = 1;
const MAX_QUESTIONS = 10;

// DEV ONLY (?dev=1): read the URL flag without a hydration mismatch — the
// server snapshot is false, the client re-reads immediately after hydrating.
const neverChanges = () => () => {};
const readDevFlag = () =>
  new URLSearchParams(window.location.search).has("dev");
const devFlagOnServer = () => false;

/** "3 days ago" — for the resume card. */
function timeAgo(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (minutes < 60) return rtf.format(-Math.max(0, minutes), "minute");
  if (minutes < 60 * 24) return rtf.format(-Math.round(minutes / 60), "hour");
  return rtf.format(-Math.round(minutes / (60 * 24)), "day");
}


/** The setup screen's −/+ counter: question count, or Pinpoint's take count. */
function CountStepper({
  title,
  hint,
  unit,
  value,
  min,
  max,
  onChange,
}: {
  title: string;
  hint: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  const step =
    "flex h-10 w-10 items-center justify-center rounded-full border border-ink bg-white text-xl font-bold transition-colors hover:bg-lime disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-white";
  return (
    <div className="flex flex-col gap-4 rounded-[20px] border border-ink bg-grey px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-[15px] font-bold">{title}</p>
        <p className="mt-0.5 text-xs text-[var(--muted)]">{hint}</p>
      </div>
      <div className="flex items-center gap-3">
        <button
          onClick={() => onChange(Math.max(min, value - 1))}
          disabled={value <= min}
          aria-label={`Fewer ${unit}`}
          className={step}
        >
          −
        </button>
        <span
          aria-live="polite"
          className="w-10 text-center text-3xl font-bold tabular-nums"
        >
          {value}
        </span>
        <button
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
          aria-label={`More ${unit}`}
          className={step}
        >
          +
        </button>
      </div>
    </div>
  );
}

export default function Home() {
  // The splash sits in front of the whole app rather than being a fourth
  // Stage: it has no session state of its own, and restarting an interview
  // should drop the user back on setup, not back out to the title screen.
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [stage, setStage] = useState<Stage>("setup");
  const [mode, setMode] = useState<Mode>("basic");
  const [occupation, setOccupation] = useState("");
  const [totalQuestions, setTotalQuestions] = useState(DEFAULT_QUESTIONS);
  const [qCount, setQCount] = useState(0);
  const [currentQuestion, setCurrentQuestion] = useState("");
  const [history, setHistory] = useState<Turn[]>([]);
  const [report, setReport] = useState<Report | null>(null);

  // Pinpoint Practice: which attempt at the one question, and where it came from.
  const [take, setTake] = useState(1);
  const [totalTakes, setTotalTakes] = useState(DEFAULT_PINPOINT_TAKES);
  const [questionSource, setQuestionSource] =
    useState<QuestionSource>("generate");
  const [ownQuestion, setOwnQuestion] = useState("");
  // Pressure: the area the current question is chasing, and the thread's depth.
  const [probe, setProbe] = useState<Probe | null>(null);
  const [probeDepth, setProbeDepth] = useState(0);

  const [isRecording, setIsRecording] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  // Saved history: the session this interview writes to (resolves to null when
  // it could not be created), a non-blocking save warning, and an unfinished
  // interview the setup screen offers to resume.
  const sessionIdRef = useRef<Promise<string | null> | null>(null);
  const [saveWarning, setSaveWarning] = useState("");
  const [resumable, setResumable] = useState<ResumableSession | null>(null);
  const [resumedAgo, setResumedAgo] = useState("");

  const [countdown, setCountdown] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const autoSubmitRef = useRef(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedDuration, setRecordedDuration] = useState(0);

  // DEV ONLY (?dev=1): type answers instead of speaking them. Delete this
  // block, the dev panel below, and the transcript branch in /api/respond.
  const devMode = useSyncExternalStore(
    neverChanges,
    readDevFlag,
    devFlagOnServer
  );
  const [typedAnswer, setTypedAnswer] = useState("");
  const [typedWpm, setTypedWpm] = useState(145);

  const lastTurn = history.length > 0 ? history[history.length - 1] : null;

  const isPinpoint = mode === "pinpoint";
  const isPressure = mode === "pressure";
  // Pinpoint drills a single question, so its progress is takes, not questions.
  const askedQuestions = isPinpoint ? 1 : totalQuestions;
  const progressSteps = isPinpoint ? totalTakes : totalQuestions;
  const progressIndex = isPinpoint ? take - 1 : qCount - 1;
  const pinpointQuestionReady =
    !isPinpoint || questionSource === "generate" || ownQuestion.trim() !== "";

  async function handleStart() {
    if (!occupation.trim() || !pinpointQuestionReady) return;
    setError("");
    setTake(1);
    setProbe(null);
    setProbeDepth(0);

    // The API routes need a session; a first-time visitor becomes a guest.
    const auth = await ensureSession();
    if (!auth.ok) {
      setError(auth.error);
      return;
    }

    // An imported question needs no model call — open the drill on it directly.
    if (isPinpoint && questionSource === "own") {
      setCurrentQuestion(ownQuestion.trim());
      setQCount(1);
      setStage("interview");
      beginSaving(ownQuestion.trim());
      return;
    }

    setIsBusy(true);
    try {
      const res = await fetch("/api/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ occupation, mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start interview.");
      setCurrentQuestion(data.question);
      setQCount(1);
      setStage("interview");
      beginSaving(data.question);
      if (mode === "fast" && !devMode) setCountdown(READ_SECONDS);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setIsBusy(false);
    }
  }

  async function startRecording() {
    if (isRecording) return;
    setError("");
    setCountdown(0);
    setElapsed(0);
    setRecordedBlob(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);

      const audioCtx = new AudioContext();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        setRecordedBlob(blob);
        setRecordedDuration((Date.now() - recordStartRef.current) / 1000);
        stream.getTracks().forEach((track) => track.stop());
        analyserRef.current = null;
        audioCtxRef.current?.close();
        audioCtxRef.current = null;
      };
      recordStartRef.current = Date.now();
      recorder.start();
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      setError("Microphone access is required to record your answer.");
    }
  }

  function stopRecording() {
    mediaRecorderRef.current?.stop();
    setIsRecording(false);
    if (mode === "fast") autoSubmitRef.current = true;
  }

  async function handleSubmitAnswer(blob: Blob | null = recordedBlob) {
    if (!blob) {
      setError("Please record an answer before submitting.");
      return;
    }
    await sendAnswer((formData) => {
      formData.append("audio", blob, "answer.webm");
      formData.append("durationSec", String(recordedDuration));
    });
  }

  /** DEV ONLY: submit typed text as the answer, with a pace to score it on. */
  async function handleSubmitTyped() {
    const text = typedAnswer.trim();
    if (!text) return;
    const words = text.split(/\s+/).filter(Boolean).length;
    // Send the duration that reproduces the chosen pace, so delivery is scored
    // against a real WPM instead of the zero a typed answer would imply.
    const seconds = (words / Math.max(1, typedWpm)) * 60;
    setTypedAnswer("");
    await sendAnswer((formData) => {
      formData.append("transcript", text);
      formData.append("durationSec", String(seconds));
    });
  }

  async function sendAnswer(attach: (formData: FormData) => void) {
    setError("");
    setIsBusy(true);
    try {
      const formData = new FormData();
      attach(formData);
      formData.append("occupation", occupation);
      formData.append("qCount", String(qCount));
      formData.append("currentQuestion", currentQuestion);
      formData.append("history", JSON.stringify(history));
      formData.append("mode", mode);
      formData.append("totalQuestions", String(askedQuestions));
      formData.append("take", String(take));
      formData.append("totalTakes", String(totalTakes));
      formData.append("probeDepth", String(probeDepth));

      const res = await fetch("/api/respond", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to process your answer.");

      setHistory(data.history);
      setRecordedBlob(null);
      void saveAnswer(data);

      if (data.done) {
        setReport(data.report);
        setStage("complete");
      } else {
        setCurrentQuestion(data.nextQuestion);
        setQCount(data.nextQCount);
        setTake(data.nextTake ?? 1);
        setProbe(data.probe ?? null);
        setProbeDepth(data.nextProbeDepth ?? 0);
        if (mode === "fast" && !devMode) setCountdown(READ_SECONDS);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setIsBusy(false);
    }
  }

  function handleRestart() {
    setStage("setup");
    setOccupation("");
    setQCount(0);
    setCurrentQuestion("");
    setHistory([]);
    setReport(null);
    setRecordedBlob(null);
    setCountdown(0);
    setElapsed(0);
    setTake(1);
    setProbe(null);
    setProbeDepth(0);
    autoSubmitRef.current = false;
    setError("");
    sessionIdRef.current = null;
    setSaveWarning("");
  }

  // ---- Persistence (additive): the interview never waits on, or fails
  // because of, a save. A failed save shows a warning and is logged server-side.

  function warnSaveFailed(message: string) {
    setSaveWarning(
      `${message} You can keep going — this interview just may not appear in your history.`
    );
  }

  /** Opens the saved session in the background once the first question is known. */
  function beginSaving(firstQuestion: string) {
    setResumable(null);
    setSaveWarning("");
    sessionIdRef.current = startSessionAction({
      mode,
      occupation,
      totalQuestions: askedQuestions,
      totalTakes,
      questionSource,
      ownQuestion,
      currentQuestion: firstQuestion,
    }).then(
      (result) => {
        if (result.ok) return result.data.sessionId;
        warnSaveFailed(result.error);
        return null;
      },
      () => {
        warnSaveFailed("Your progress couldn't be saved.");
        return null;
      }
    );
  }

  /** Upserts the turn /api/respond just scored, then advances or completes the session. */
  async function saveAnswer(data: {
    done: boolean;
    history: Turn[];
    report?: Report;
    nextQuestion?: string;
    nextQCount?: number;
    nextTake?: number;
    probe?: Probe | null;
    nextProbeDepth?: number;
  }) {
    const sessionId = await sessionIdRef.current;
    if (!sessionId) return;
    const turnIndex = data.history.length - 1;
    try {
      const result = await recordAnswerAction({
        sessionId,
        turnIndex,
        turn: data.history[turnIndex],
        ...(data.done
          ? { report: data.report }
          : {
              next: {
                currentQuestion: data.nextQuestion,
                qCount: data.nextQCount,
                take: data.nextTake ?? 1,
                probe: data.probe ?? null,
                probeDepth: data.nextProbeDepth ?? 0,
              },
            }),
      });
      if (result.ok) setSaveWarning("");
      else warnSaveFailed(result.error);
    } catch {
      warnSaveFailed("Your progress couldn't be saved.");
    }
  }

  function handleResume(saved: ResumableSession) {
    setError("");
    setMode(saved.mode);
    setOccupation(saved.occupation);
    if (saved.mode === "pinpoint") {
      setTotalTakes(saved.totalTakes);
      setQuestionSource(saved.questionSource);
      setOwnQuestion(saved.ownQuestion);
    } else {
      setTotalQuestions(saved.totalQuestions);
    }
    setCurrentQuestion(saved.currentQuestion);
    setQCount(saved.qCount);
    setTake(saved.take);
    setProbe(saved.probe);
    setProbeDepth(saved.probeDepth);
    setHistory(saved.history);
    setReport(null);
    setRecordedBlob(null);
    sessionIdRef.current = Promise.resolve(saved.id);
    setResumable(null);
    setSaveWarning("");
    setStage("interview");
    if (saved.mode === "fast" && !devMode) setCountdown(READ_SECONDS);
  }

  async function handleAbandon(saved: ResumableSession) {
    setResumable(null);
    try {
      const result = await abandonSessionAction(saved.id);
      if (!result.ok) warnSaveFailed(result.error);
    } catch {
      warnSaveFailed("Your progress couldn't be saved.");
    }
  }

  // Sign the visitor in (as a guest if need be) while the splash is up, then
  // look for an interview they left part-way through.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const auth = await ensureSession();
      if (!auth.ok || cancelled) return;
      try {
        const result = await getResumableSessionAction();
        if (cancelled) return;
        if (result.ok) {
          setResumable(result.data);
          if (result.data) setResumedAgo(timeAgo(result.data.updatedAt));
        } else {
          setSaveWarning("Couldn't check for an interview you left unfinished.");
        }
      } catch {
        // Offline or the action failed outright: nothing to offer, say so.
        if (!cancelled) {
          setSaveWarning("Couldn't check for an interview you left unfinished.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const startRecordingRef = useRef(startRecording);
  useEffect(() => {
    startRecordingRef.current = startRecording;
  });

  // Fast mode: tick down the reading window, then start recording for them.
  useEffect(() => {
    if (mode !== "fast" || stage !== "interview" || countdown <= 0) return;
    const id = setTimeout(() => {
      if (countdown === 1) startRecordingRef.current();
      setCountdown(countdown - 1);
    }, 1000);
    return () => clearTimeout(id);
  }, [mode, stage, countdown]);

  useEffect(() => {
    if (!isRecording) return;
    const id = setInterval(() => {
      setElapsed((Date.now() - recordStartRef.current) / 1000);
    }, 200);
    return () => clearInterval(id);
  }, [isRecording]);

  useEffect(() => {
    if (!recordedBlob || !autoSubmitRef.current) return;
    autoSubmitRef.current = false;
    handleSubmitAnswer(recordedBlob);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordedBlob]);

  // Live level meter drawn straight to canvas so it never re-renders React.
  useEffect(() => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!isRecording || !canvas || !analyser) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const bins = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      analyser.getByteFrequencyData(bins);

      const bars = 40;
      const gap = 3;
      const barW = (w - gap * (bars - 1)) / bars;
      for (let i = 0; i < bars; i++) {
        const level = bins[Math.floor((i / bars) * bins.length)] / 255;
        const barH = Math.max(3, level * h);
        ctx.fillStyle = "#191a23";
        ctx.globalAlpha = 0.25 + level * 0.75;
        ctx.beginPath();
        ctx.roundRect(i * (barW + gap), (h - barH) / 2, barW, barH, barW / 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [isRecording]);

  const modeLocked = stage === "interview";
  const activeMode = MODES.find((m) => m.id === mode)!;

  function handleSelectMode(next: Mode) {
    if (modeLocked) return;
    setMode(next);
    if (stage === "complete") handleRestart();
  }

  if (!splashDismissed) {
    return <Splash onContinue={() => setSplashDismissed(true)} />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-white p-4 sm:p-6">
      <div className="flex w-full flex-1 flex-col gap-5 lg:flex-row lg:gap-6">
        <aside className="w-full shrink-0 lg:w-[300px]">
          <div className="mb-4 flex items-center gap-3">
            <Logo />
            <div>
              <p className="text-[17px] font-bold tracking-tight">Career Coach</p>
              <p className="label">Interview Simulator</p>
            </div>
          </div>
          <div className="mb-8 px-1">
            <AccountBar showHistory={stage !== "interview"} />
          </div>

          <p className="label mb-3 px-1">Select mode</p>
          <div className="flex flex-col gap-4">
            {MODES.map((m, i) => {
              const selected = m.id === mode;
              return (
                <button
                  key={m.id}
                  onClick={() => handleSelectMode(m.id)}
                  disabled={modeLocked && !selected}
                  aria-pressed={selected}
                  aria-label={`${m.name} mode — ${m.tagline}. ${m.meta}`}
                  className={`card p-4 text-left transition-all duration-200 ${
                    selected ? "card-lime" : "hover:bg-grey"
                  } ${
                    modeLocked && !selected
                      ? "cursor-not-allowed opacity-35"
                      : "cursor-pointer"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-ink text-[12px] font-bold ${
                        selected ? "bg-ink text-lime" : "bg-lime text-ink"
                      }`}
                    >
                      {i + 1}
                    </span>
                    <span className="flex flex-col">
                      <span className="text-[15px] font-bold">{m.name}</span>
                      <span className="text-xs text-[var(--muted)]">
                        {m.tagline}
                      </span>
                    </span>
                  </span>

                  <span
                    className={`grid transition-[grid-template-rows,opacity] duration-300 ${
                      selected
                        ? "mt-3 grid-rows-[1fr] opacity-100"
                        : "grid-rows-[0fr] opacity-0"
                    }`}
                  >
                    <span className="overflow-hidden">
                      <span className="block border-t border-ink/20 pt-3 text-[13px] leading-relaxed">
                        {m.description}
                      </span>
                      <span className="mt-2.5 inline-block rounded-md bg-ink px-2 py-1 text-[10px] font-medium tracking-wider text-lime uppercase">
                        {m.meta}
                      </span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {modeLocked && (
            <p className="label mt-4 px-1 leading-relaxed">
              Locked until this session ends
            </p>
          )}
        </aside>

        <main className="card flex min-w-0 flex-1 flex-col p-7 sm:p-10">
          <div className="mb-7 flex items-center justify-between gap-4 border-b border-ink/15 pb-5">
            <p className="label">
              {stage === "setup"
                ? "New session"
                : stage === "interview"
                  ? `Session · ${occupation}`
                  : "Session complete"}
            </p>
            <span className="rounded-full border border-ink bg-lime px-3.5 py-1.5 text-[11px] font-bold tracking-wider uppercase">
              {activeMode.name}
            </span>
          </div>

          {error && (
            <p className="rise mb-6 rounded-2xl border border-ink bg-ink px-5 py-4 text-sm text-white">
              {error}
            </p>
          )}

          {saveWarning && (
            <p
              role="status"
              className="rise mb-6 rounded-2xl border border-ink bg-grey px-5 py-3 text-sm"
            >
              {saveWarning}
            </p>
          )}

          {stage === "setup" && (
            <div className="rise my-auto flex max-w-4xl flex-col gap-8">
              {resumable && (
                <div className="rise flex flex-col gap-4 rounded-[20px] border border-ink bg-lime px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-[15px] font-bold">
                      Pick up where you left off ·{" "}
                      {resumable.occupation}
                    </p>
                    <p className="mt-0.5 text-xs text-ink/70">
                      {MODES.find((m) => m.id === resumable.mode)?.name} ·{" "}
                      {resumable.mode === "pinpoint"
                        ? `take ${resumable.take} of ${resumable.totalTakes}`
                        : `question ${resumable.qCount} of ${resumable.totalQuestions}`}{" "}
                      · last active {resumedAgo}. Starting a new interview
                      abandons it.
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-3">
                    <button
                      onClick={() => handleResume(resumable)}
                      className="btn btn-dark px-5 py-3 text-[14px]"
                    >
                      Resume interview
                    </button>
                    <button
                      onClick={() => handleAbandon(resumable)}
                      className="btn btn-white px-5 py-3 text-[14px]"
                    >
                      Abandon
                    </button>
                  </div>
                </div>
              )}

              <div>
                <h1 className="text-[34px] leading-[1.05] font-bold tracking-tight sm:text-[52px]">
                  Who are you <span className="mark">interviewing</span> as?
                </h1>
                <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[var(--muted)]">
                  Questions from an AI hiring manager, scored on what you say and
                  how you say it.
                </p>
              </div>

              <div className="flex flex-col gap-4 sm:flex-row">
                <input
                  className="w-full rounded-[14px] border border-ink bg-white px-5 py-4 text-[15px] placeholder-[var(--faint)] outline-none focus:bg-lime/20"
                  placeholder="e.g. Software Engineer, Product Manager"
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleStart()}
                />
                <button
                  onClick={handleStart}
                  disabled={isBusy || !occupation.trim() || !pinpointQuestionReady}
                  className="btn btn-dark shrink-0 px-7 py-4 text-[15px] disabled:cursor-not-allowed"
                >
                  {isBusy ? "Preparing…" : "Start Interview"}
                </button>
              </div>

              {isPinpoint ? (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-4 rounded-[20px] border border-ink bg-grey px-5 py-4">
                    <div>
                      <p className="text-[15px] font-bold">Which question?</p>
                      <p className="mt-0.5 text-xs text-[var(--muted)]">
                        You will answer this one on every take
                      </p>
                    </div>
                    <div className="flex flex-col gap-3 sm:flex-row">
                      {(
                        [
                          ["generate", "Generate one for me"],
                          ["own", "Use my own question"],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          onClick={() => setQuestionSource(id)}
                          aria-pressed={questionSource === id}
                          className={`flex-1 cursor-pointer rounded-[14px] border border-ink px-4 py-3 text-[13px] font-bold transition-colors ${
                            questionSource === id
                              ? "bg-lime"
                              : "bg-white hover:bg-lime/30"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {questionSource === "own" && (
                      <textarea
                        rows={3}
                        className="w-full resize-none rounded-[14px] border border-ink bg-white px-5 py-4 text-[15px] leading-relaxed placeholder-[var(--faint)] outline-none focus:bg-lime/20"
                        placeholder="Paste the question you want to drill — e.g. Tell me about a time you disagreed with your manager."
                        value={ownQuestion}
                        onChange={(e) => setOwnQuestion(e.target.value)}
                      />
                    )}
                  </div>
                  <CountStepper
                    title="How many takes?"
                    hint={`Anywhere from ${MIN_PINPOINT_TAKES} to ${MAX_PINPOINT_TAKES} — coaching lands between each one`}
                    unit="takes"
                    value={totalTakes}
                    min={MIN_PINPOINT_TAKES}
                    max={MAX_PINPOINT_TAKES}
                    onChange={setTotalTakes}
                  />
                </div>
              ) : (
                <CountStepper
                  title="How many questions?"
                  hint={`Anywhere from ${MIN_QUESTIONS} to ${MAX_QUESTIONS}`}
                  unit="questions"
                  value={totalQuestions}
                  min={MIN_QUESTIONS}
                  max={MAX_QUESTIONS}
                  onChange={setTotalQuestions}
                />
              )}

              <div className="grid grid-cols-3 gap-4">
                {[
                  isPinpoint
                    ? [pad(totalTakes), "Takes"]
                    : [pad(totalQuestions), "Questions"],
                  ["AI", "Interviewer"],
                  ["WPM", "Pace tracked"],
                ].map(([big, small]) => (
                  <div
                    key={small}
                    className="rounded-2xl border border-ink bg-grey px-4 py-4"
                  >
                    <p className="text-2xl font-bold">{big}</p>
                    <p className="label mt-1">{small}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {stage === "interview" && (
            <div className="flex flex-col gap-6">
              <div>
                <div className="mb-3 flex gap-2">
                  {Array.from({ length: progressSteps }).map((_, i) => (
                    <div
                      key={i}
                      className={`h-2.5 flex-1 rounded-full border border-ink transition-all duration-500 ${
                        i < progressIndex
                          ? "bg-ink"
                          : i === progressIndex
                            ? "breathe bg-lime"
                            : "bg-grey"
                      }`}
                    />
                  ))}
                </div>
                <p className="label">
                  {isPinpoint
                    ? `Take ${pad(take)} of ${pad(totalTakes)}`
                    : `Question ${pad(qCount)} of ${pad(totalQuestions)}`}
                </p>
              </div>

              <div
                key={`${qCount}-${take}`}
                className="rise rounded-[28px] border border-ink bg-ink p-7"
              >
                <p className="mb-3 text-[11px] font-bold tracking-wider text-lime uppercase">
                  {isPressure && probe
                    ? `Digging in · ${probe.name}`
                    : isPinpoint && take > 1
                      ? `Take ${take} · same question, with the coaching above`
                      : "The interviewer asks"}
                </p>
                <p className="max-w-4xl text-xl leading-snug font-medium text-white sm:text-[30px]">
                  {currentQuestion}
                </p>
              </div>

              {scoresEachAnswer(mode) && lastTurn?.feedback && (
                <div className="rise rounded-[28px] border border-ink bg-lime p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <p className="text-[11px] font-bold tracking-wider uppercase">
                      {isPinpoint
                        ? `Take ${pad(take - 1)} scored`
                        : `Scored answer ${pad(qCount - 1)}`}
                    </p>
                    <span className="flex gap-2">
                      <span className="rounded-full border border-ink bg-white px-3 py-1 text-[11px] font-bold">
                        {lastTurn.wpm} WPM
                      </span>
                      <span className="rounded-full border border-ink bg-ink px-3 py-1 text-[11px] font-bold text-lime">
                        {totalScore(lastTurn.feedback.scores)}/{MAX_SCORE}
                      </span>
                    </span>
                  </div>
                  <div className="flex flex-col gap-4">
                    <div>
                      <p className="label mb-1.5 text-ink/60">Filler words</p>
                      <p className="text-[15px]">
                        {lastTurn.feedback.fillers.length > 0 ? (
                          <>
                            {lastTurn.feedback.fillers.map((f) => (
                              <span
                                key={f.word}
                                className="mr-2 inline-block rounded-md border border-ink bg-white px-2 py-0.5 text-xs font-medium"
                              >
                                {f.word} ×{f.count}
                              </span>
                            ))}
                            <span className="text-[var(--muted)]">
                              {lastTurn.feedback.fillerRate}% of your words
                            </span>
                          </>
                        ) : (
                          "None detected. Clean delivery."
                        )}
                      </p>
                    </div>
                    <div className="flex flex-col gap-4 border-t border-ink/20 pt-4">
                      {lastTurn.feedback.scores.map((score) => (
                        <ScoreRow key={score.id} score={score} onLime />
                      ))}
                    </div>
                    {lastTurn.feedback.tip && (
                      <div className="rounded-2xl border border-ink bg-ink px-5 py-4">
                        <p className="mb-1 text-[11px] font-bold tracking-wider text-lime uppercase">
                          Try this next
                        </p>
                        <p className="text-[15px] leading-relaxed text-white">
                          {lastTurn.feedback.tip}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {!scoresEachAnswer(mode) && lastTurn && (
                <div className="rounded-[28px] border border-ink bg-grey px-6 py-5">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="label">Previous answer</p>
                    <span className="rounded-full border border-ink bg-white px-3 py-1 text-[11px] font-bold">
                      {lastTurn.wpm} WPM
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-[var(--muted)]">
                    &ldquo;{lastTurn.answer}&rdquo;
                  </p>
                </div>
              )}

              {/* DEV ONLY (?dev=1) — delete this whole block when done. */}
              {devMode && (
                <div className="rounded-[28px] border-2 border-dashed border-ink bg-white p-5">
                  <div className="mb-3 flex items-center justify-between gap-4">
                    <p className="text-[11px] font-bold tracking-wider uppercase">
                      Dev · typed answer
                    </p>
                    <label className="flex items-center gap-2 text-[11px] font-bold tracking-wider uppercase">
                      Pace
                      <input
                        type="number"
                        min={40}
                        max={260}
                        value={typedWpm}
                        onChange={(e) => setTypedWpm(Number(e.target.value))}
                        className="w-16 rounded-lg border border-ink bg-white px-2 py-1 text-right text-[13px] tabular-nums outline-none focus:bg-lime/20"
                      />
                      WPM
                    </label>
                  </div>
                  <textarea
                    value={typedAnswer}
                    onChange={(e) => setTypedAnswer(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        handleSubmitTyped();
                      }
                    }}
                    rows={4}
                    placeholder="Type the answer to grade — no microphone needed."
                    className="w-full resize-y rounded-2xl border border-ink bg-white px-4 py-3 text-[15px] leading-relaxed placeholder-[var(--faint)] outline-none focus:bg-lime/10"
                  />
                  <div className="mt-3 flex items-center gap-4">
                    <button
                      onClick={handleSubmitTyped}
                      disabled={isBusy || !typedAnswer.trim()}
                      className="btn btn-dark px-6 py-3 text-[14px] disabled:cursor-not-allowed"
                    >
                      {isBusy ? "Evaluating…" : "Submit typed answer"}
                    </button>
                    <p className="text-xs text-[var(--muted)]">
                      {typedAnswer.trim().split(/\s+/).filter(Boolean).length}{" "}
                      words · scored as {typedWpm} WPM · ⌘↵ to submit
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-col items-center gap-4 rounded-[28px] border border-dashed border-ink/40 px-6 py-8">
                <div className="relative flex h-24 w-24 items-center justify-center">
                  {isRecording && (
                    <>
                      <span className="pulse-ring absolute inset-2 rounded-full bg-lime" />
                      <span
                        className="pulse-ring absolute inset-2 rounded-full bg-lime"
                        style={{ animationDelay: "0.9s" }}
                      />
                    </>
                  )}
                  <button
                    onClick={isRecording ? stopRecording : startRecording}
                    disabled={isBusy}
                    aria-label={isRecording ? "Stop recording" : "Start recording"}
                    className={`relative z-10 flex h-[72px] w-[72px] items-center justify-center rounded-full border border-ink transition-transform duration-150 hover:scale-105 disabled:opacity-30 ${
                      isRecording ? "bg-lime" : "bg-ink"
                    }`}
                    style={{ boxShadow: "0 4px 0 0 #191a23" }}
                  >
                    {isRecording ? (
                      <span className="h-5 w-5 rounded-[5px] bg-ink" />
                    ) : countdown > 0 ? (
                      <span className="text-2xl font-bold text-lime">
                        {countdown}
                      </span>
                    ) : (
                      <span className="h-5 w-5 rounded-full bg-lime" />
                    )}
                  </button>
                </div>

                <canvas
                  ref={canvasRef}
                  className={`w-full max-w-[300px] transition-all duration-300 ${
                    isRecording ? "h-10 opacity-100" : "h-0 opacity-0"
                  }`}
                />

                <p className="text-center text-sm text-[var(--muted)]">
                  {isRecording
                    ? mode === "fast"
                      ? `Recording · ${elapsed.toFixed(0)}s — tap to stop and submit`
                      : `Recording · ${elapsed.toFixed(0)}s — tap to stop`
                    : countdown > 0
                      ? `Read the question — recording starts in ${countdown}s`
                      : isBusy
                        ? "Processing your answer…"
                        : recordedBlob
                          ? `Recorded ${recordedDuration.toFixed(1)}s — tap to re-record`
                          : "Tap to record your answer"}
                </p>

              </div>

              {mode === "fast" ? (
                <p className="label text-center leading-relaxed">
                  {isBusy
                    ? "Submitting your answer…"
                    : "Answers submit automatically — no re-records"}
                </p>
              ) : (
                <button
                  onClick={() => handleSubmitAnswer()}
                  disabled={isBusy || !recordedBlob}
                  className="btn btn-dark self-start px-7 py-4 text-[15px] disabled:cursor-not-allowed"
                >
                  {isBusy ? "Evaluating your answer…" : "Submit Answer"}
                </button>
              )}
            </div>
          )}

          {stage === "complete" && report && (
            <div className="rise flex flex-col gap-6">
              <InterviewReport
                report={report}
                history={history}
                mode={mode}
                occupation={occupation}
                totalQuestions={totalQuestions}
                totalTakes={totalTakes}
              />

              <button
                onClick={handleRestart}
                className="btn btn-lime self-start px-7 py-4 text-[15px]"
              >
                Start a new interview
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
