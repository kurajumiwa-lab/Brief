import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Brain, Check, X } from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import { digestAPI } from "@/lib/api";

/**
 * Business Power — one question a day, four options, one truth, and an
 * explanation that is the real lesson. Renders NOTHING when no question is
 * published. The answer is real bookkeeping (one row per member), and the
 * feedback teaches — the Reader's Digest's Word Power habit, transplanted to
 * business knowledge.
 */
export default function BusinessPowerCard() {
  const token = useAuthStore((s) => s.token);
  const [quiz, setQuiz] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    digestAPI
      .today()
      .then((res) => alive && setQuiz(res.data?.quiz || null))
      .catch(() => alive && setQuiz(null));
    return () => {
      alive = false;
    };
  }, []);

  if (!quiz) return null;

  const answer = async (index) => {
    if (busy || result || !token) return;
    setBusy(true);
    try {
      const res = await digestAPI.answer(quiz.id, index);
      setResult({ picked: index, ...res.data });
    } catch {
      /* the question stays; a bad line is not the member's problem */
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      data-testid="business-power"
      className="mt-4 rounded-2xl border border-stone-200 bg-white p-4"
    >
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
        <Brain size={13} aria-hidden="true" />
        Business Power
      </div>
      <h3 className="mt-1.5 text-[15px] font-bold leading-snug text-zinc-900">
        {quiz.question || quiz.title}
      </h3>

      {token ? (
        <div className="mt-2.5 grid gap-1.5">
          {(quiz.options || []).map((option, i) => {
            const revealed = !!result;
            const isPicked = result?.picked === i;
            const isAnswer = result?.answer_index === i;
            let tone = "border-stone-200 bg-white text-zinc-700 hover:border-zinc-400";
            if (revealed && isAnswer) tone = "border-emerald-300 bg-emerald-50 text-emerald-800";
            else if (revealed && isPicked) tone = "border-red-300 bg-red-50 text-red-700";
            else if (revealed) tone = "border-stone-200 bg-stone-50 text-zinc-400";
            return (
              <button
                key={i}
                type="button"
                onClick={() => answer(i)}
                disabled={revealed || busy}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-[13px] font-medium transition-colors ${tone}`}
              >
                {option}
                {revealed && isAnswer && <Check size={14} aria-hidden="true" />}
                {revealed && isPicked && !isAnswer && <X size={14} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 text-[13px] text-zinc-500">
          <Link to="/auth" className="font-semibold text-emerald-700">
            Sign in
          </Link>{" "}
          to answer and keep your record.
        </p>
      )}

      {result && (
        <div
          data-testid="power-feedback"
          className="mt-2.5 rounded-xl bg-stone-50 p-3 text-[12.5px] leading-relaxed text-zinc-600"
        >
          <p className={result.correct ? "font-semibold text-emerald-700" : "font-semibold text-zinc-800"}>
            {result.correct ? "Correct." : `Not quite — the answer is ${quiz.options?.[result.answer_index]}.`}
          </p>
          {result.explanation && <p className="mt-1">{result.explanation}</p>}
        </div>
      )}

      {quiz.source_name && (
        <p className="mt-2 text-[11px] text-zinc-400">Source: {quiz.source_name}</p>
      )}
    </article>
  );
}
