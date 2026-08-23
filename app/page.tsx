"use client";

import { useRef, useState } from "react";

type Turn = { question: string; answer: string; wpm: number };
type Report = {
  grade: string;
  contentAssessment: string;
  deliveryAssessment: string;
  strengths: string[];
  improvements: string[];
};
type Stage = "setup" | "interview" | "complete";

const TOTAL_QUESTIONS = 5;
const WPM_SCALE_MAX = 220;
const IDEAL_WPM_MIN = 130;
const IDEAL_WPM_MAX = 160;

export default function Home() {
  const [stage, setStage] = useState<Stage>("setup");
  const [occupation, setOccupation] = useState("");
  const [qCount, setQCount] = useState(0);
  const [currentQuestion, setCurrentQuestion] = useState("");
  const [history, setHistory] = useState<Turn[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [lastTurn, setLastTurn] = useState<Turn | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedDuration, setRecordedDuration] = useState(0);

  async function handleStart() {
    if (!occupation.trim()) return;
    setError("");
    setIsBusy(true);
    try {
      const res = await fetch("/api/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ occupation }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start interview.");
      setCurrentQuestion(data.question);
      setQCount(1);
      setStage("interview");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setIsBusy(false);
    }
  }

  async function startRecording() {
    setError("");
    setRecordedBlob(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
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
  }

  async function handleSubmitAnswer() {
    if (!recordedBlob) {
      setError("Please record an answer before submitting.");
      return;
    }
    setError("");
    setIsBusy(true);
    try {
      const formData = new FormData();
      formData.append("audio", recordedBlob, "answer.webm");
      formData.append("occupation", occupation);
      formData.append("qCount", String(qCount));
      formData.append("currentQuestion", currentQuestion);
      formData.append("history", JSON.stringify(history));
      formData.append("durationSec", String(recordedDuration));

      const res = await fetch("/api/respond", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to process your answer.");

      setHistory(data.history);
      setRecordedBlob(null);

      if (data.done) {
        setReport(data.report);
        setStage("complete");
      } else {
        setLastTurn({
          question: currentQuestion,
          answer: data.transcript,
          wpm: data.wpm,
        });
        setCurrentQuestion(data.nextQuestion);
        setQCount(data.nextQCount);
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
    setLastTurn(null);
    setRecordedBlob(null);
    setError("");
  }

  const avgWpm =
    history.length > 0
      ? Math.round(history.reduce((sum, t) => sum + t.wpm, 0) / history.length)
      : 0;

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12">
      <div
        className="animate-gradient-bg pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(120deg, #1e1b4b, #6d28d9, #0e7490, #312e81)",
        }}
      />
      <div className="pointer-events-none absolute inset-0 bg-black/30" />

      <main className="relative z-10 w-full max-w-xl rounded-3xl border border-white/15 bg-white/10 p-8 shadow-2xl shadow-black/40 backdrop-blur-2xl sm:p-10">
        <div className="mb-8">
          <h1 className="bg-gradient-to-r from-violet-300 via-fuchsia-200 to-cyan-300 bg-clip-text text-3xl font-extrabold tracking-tight text-transparent">
            Career Coach
          </h1>
          <p className="mt-1 text-xs font-medium uppercase tracking-[0.2em] text-white/50">
            AI Interview Simulator
          </p>
        </div>

        {error && (
          <p className="mb-5 rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-2.5 text-sm text-red-200">
            {error}
          </p>
        )}

        {stage === "setup" && (
          <div className="flex flex-col gap-4">
            <p className="text-white/70">
              Select your target occupation to begin a 5-question mock interview.
            </p>
            <input
              className="rounded-2xl border border-white/20 bg-white/5 px-5 py-3 text-white placeholder-white/40 outline-none backdrop-blur focus:border-fuchsia-300/60 focus:ring-2 focus:ring-fuchsia-400/30"
              placeholder="e.g. Software Engineer, Product Manager, Data Scientist"
              value={occupation}
              onChange={(e) => setOccupation(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleStart()}
            />
            <button
              onClick={handleStart}
              disabled={isBusy || !occupation.trim()}
              className="rounded-2xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-500 px-5 py-3 font-semibold text-white shadow-lg shadow-fuchsia-950/40 transition-transform hover:scale-[1.02] disabled:opacity-40 disabled:hover:scale-100"
            >
              {isBusy ? "Starting…" : "Start Interview"}
            </button>
          </div>
        )}

        {stage === "interview" && (
          <div className="flex flex-col gap-5">
            <div>
              <div className="mb-2 flex gap-1.5">
                {Array.from({ length: TOTAL_QUESTIONS }).map((_, i) => (
                  <div
                    key={i}
                    className={`h-1.5 flex-1 rounded-full ${
                      i < qCount - 1
                        ? "bg-gradient-to-r from-violet-400 to-cyan-400"
                        : i === qCount - 1
                          ? "bg-white/60"
                          : "bg-white/15"
                    }`}
                  />
                ))}
              </div>
              <p className="text-xs font-semibold uppercase tracking-widest text-white/40">
                Question {qCount} of {TOTAL_QUESTIONS}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
              <p className="text-lg leading-relaxed text-white">{currentQuestion}</p>
            </div>

            {lastTurn && (
              <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/60">
                <p className="mb-1">
                  <span className="font-medium text-white/80">Previous answer:</span>{" "}
                  &ldquo;{lastTurn.answer}&rdquo;
                </p>
                <p>
                  <span className="font-medium text-white/80">Pacing:</span>{" "}
                  {lastTurn.wpm} WPM
                </p>
              </div>
            )}

            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/15 bg-white/5 py-6">
              <div className="relative flex h-20 w-20 items-center justify-center">
                {isRecording && (
                  <>
                    <span className="pulse-ring absolute inset-0 rounded-full bg-fuchsia-500/40" />
                    <span
                      className="pulse-ring absolute inset-0 rounded-full bg-fuchsia-500/40"
                      style={{ animationDelay: "0.9s" }}
                    />
                  </>
                )}
                <button
                  onClick={isRecording ? stopRecording : startRecording}
                  className={`relative z-10 flex h-16 w-16 items-center justify-center rounded-full text-xl text-white shadow-lg transition-transform hover:scale-105 ${
                    isRecording
                      ? "bg-gradient-to-br from-red-500 to-pink-600"
                      : "bg-gradient-to-br from-violet-500 to-cyan-500"
                  }`}
                >
                  {isRecording ? "■" : "●"}
                </button>
              </div>
              <p className="text-xs font-medium text-white/50">
                {isRecording
                  ? "Recording… tap to stop"
                  : recordedBlob
                    ? `Recorded ${recordedDuration.toFixed(1)}s — tap to re-record`
                    : "Tap to record your answer"}
              </p>
            </div>

            <button
              onClick={handleSubmitAnswer}
              disabled={isBusy || !recordedBlob}
              className="rounded-2xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-500 px-5 py-3 font-semibold text-white shadow-lg shadow-fuchsia-950/40 transition-transform hover:scale-[1.02] disabled:opacity-40 disabled:hover:scale-100"
            >
              {isBusy ? "Evaluating your answer…" : "Submit Answer"}
            </button>
          </div>
        )}

        {stage === "complete" && report && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-cyan-500 text-xl font-extrabold text-white shadow-lg">
                {report.grade}
              </div>
              <div>
                <h2 className="text-xl font-bold text-white">Interview Complete</h2>
                <p className="text-sm text-white/50">
                  Overall grade for the {occupation} interview
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-widest text-white/40">
                <span>Average Pacing</span>
                <span className="text-white/70">{avgWpm} WPM</span>
              </div>
              <div className="relative h-2 rounded-full bg-white/10">
                <div
                  className="absolute inset-y-0 rounded-full bg-emerald-400/25"
                  style={{
                    left: `${(IDEAL_WPM_MIN / WPM_SCALE_MAX) * 100}%`,
                    width: `${((IDEAL_WPM_MAX - IDEAL_WPM_MIN) / WPM_SCALE_MAX) * 100}%`,
                  }}
                />
                <div
                  className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-br from-violet-300 to-cyan-300 shadow"
                  style={{
                    left: `${Math.min(avgWpm, WPM_SCALE_MAX) / WPM_SCALE_MAX * 100}%`,
                  }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[10px] text-white/30">
                <span>0</span>
                <span>Ideal {IDEAL_WPM_MIN}–{IDEAL_WPM_MAX}</span>
                <span>{WPM_SCALE_MAX}</span>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-cyan-300">
                  Content
                </h3>
                <p className="text-sm leading-relaxed text-white/80">
                  {report.contentAssessment}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-cyan-300">
                  Delivery
                </h3>
                <p className="text-sm leading-relaxed text-white/80">
                  {report.deliveryAssessment}
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/5 p-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-emerald-300">
                  Strengths
                </h3>
                <ul className="space-y-1.5 text-sm text-white/80">
                  {report.strengths.map((s, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-emerald-300">+</span>
                      {s}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-amber-400/20 bg-amber-400/5 p-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-amber-300">
                  Areas to Improve
                </h3>
                <ul className="space-y-1.5 text-sm text-white/80">
                  {report.improvements.map((s, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-amber-300">→</span>
                      {s}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <button
              onClick={handleRestart}
              className="self-start rounded-2xl border border-white/20 bg-white/5 px-5 py-2.5 font-medium text-white transition-colors hover:bg-white/10"
            >
              Start a New Interview
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
