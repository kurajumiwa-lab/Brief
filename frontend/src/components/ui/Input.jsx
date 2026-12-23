import { forwardRef, useId } from "react";
import { cn } from "@/lib/utils";

// The pull toward (docs/frameless-home.md): fields are dents in the paper —
// fill and shadow carry the affordance, never a drawn line. Daylight-proof:
// an earlier "tinted fill alone" attempt washed out in bright light (the v3
// lesson); the recess shadow reads in any light. The states form a pull —
// rest is a dent, hover starts to lift it, focus completes the lift with the
// brand halo. Errors speak as a soft red halo, not a red box.
export const fieldBase =
  "w-full rounded-xl bg-surface-2 text-sm text-ink-1 placeholder:text-ink-4 " +
  "shadow-[var(--shadow-field)] transition-[box-shadow,background-color] duration-1 ease-out " +
  "hover:shadow-[var(--shadow-field),var(--shadow-xs)] " +
  "focus:outline-none focus:shadow-[var(--shadow-field),var(--shadow-sm)] focus:ring-4 focus:ring-brand-500/20 " +
  "disabled:opacity-50 disabled:shadow-none disabled:cursor-not-allowed";

export const fieldError = "ring-2 ring-red-500/35 focus:ring-red-500/25";

export function FieldLabel({ htmlFor, children, required }) {
  if (!children) return null;
  return (
    <label htmlFor={htmlFor} className="block text-2xs font-semibold text-ink-2 mb-1.5">
      {children}
      {required && (
        <span className="text-red-500 ml-0.5" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );
}

export function FieldMeta({ error, hint, id }) {
  if (!error && !hint) return null;
  return (
    <p id={id} className={cn("mt-1.5 text-2xs", error ? "text-red-600 dark:text-red-400 font-medium" : "text-ink-4")} role={error ? "alert" : undefined}>
      {error || hint}
    </p>
  );
}

const Input = forwardRef(function Input(
  { label, error, hint, icon: Icon, prefix, suffix, className, wrapperClassName, id, required, ...rest },
  ref
) {
  const autoId = useId();
  const inputId = id || autoId;
  const metaId = `${inputId}-meta`;
  return (
    <div className={wrapperClassName}>
      <FieldLabel htmlFor={inputId} required={required}>
        {label}
      </FieldLabel>
      <div className="relative">
        {Icon && <Icon size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-4 pointer-events-none" aria-hidden="true" />}
        {prefix && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-2xs text-ink-4 font-medium pointer-events-none">{prefix}</span>}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? metaId : undefined}
          className={cn(fieldBase, "h-10 px-3", Icon && "pl-9", prefix && "pl-11", suffix && "pr-11", error && fieldError, className)}
          {...rest}
        />
        {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-2xs text-ink-4 font-medium pointer-events-none">{suffix}</span>}
      </div>
      <FieldMeta error={error} hint={hint} id={metaId} />
    </div>
  );
});

export default Input;
