"use client";

/**
 * Mobil öncelikli form parçaları: en az 48 px dokunma alanı, yerel (native) seçiciler.
 */
import { Check } from "lucide-react";
import { type ComponentProps, type ReactNode, useId } from "react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor?: string;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground in-data-settings:text-sm">{hint}</p> : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-destructive in-data-settings:text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const inputClass =
  "h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive dark:bg-input/30";

export function TextInput({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(inputClass, className)} {...props} />;
}

export function TextArea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(inputClass, "h-auto min-h-24 py-2", className)} {...props} />;
}

export function NativeSelect({
  className,
  options,
  placeholder,
  ...props
}: Omit<ComponentProps<"select">, "children"> & {
  options: readonly { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <select className={cn(inputClass, "appearance-auto pr-2", className)} {...props}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Büyük seçim çipleri (tek ya da çoklu seçim). */
export function ChoiceChips<T extends string | number>({
  options,
  value,
  onChange,
  multiple,
  className,
  ariaLabel,
  size = "md",
}: {
  options: readonly { value: T; label: ReactNode; description?: ReactNode }[];
  value: T | T[] | null;
  onChange: (next: T | T[]) => void;
  multiple?: boolean;
  className?: string;
  ariaLabel?: string;
  size?: "md" | "lg";
}) {
  const selected = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <div role={multiple ? "group" : "radiogroup"} aria-label={ariaLabel} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => {
        const on = selected(o.value);
        return (
          <button
            key={String(o.value)}
            type="button"
            role={multiple ? "checkbox" : "radio"}
            aria-checked={on}
            onClick={() => {
              if (multiple) {
                const arr = Array.isArray(value) ? value : [];
                onChange(on ? arr.filter((x) => x !== o.value) : [...arr, o.value]);
              } else {
                onChange(o.value);
              }
            }}
            className={cn(
              "inline-flex min-h-12 items-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors",
              size === "lg" && "min-h-14 px-5 text-base",
              o.description && "in-data-settings:w-full in-data-settings:py-2.5",
              on
                ? "border-primary bg-primary text-primary-foreground in-data-settings:bg-primary/10 in-data-settings:text-foreground in-data-settings:ring-1 in-data-settings:ring-primary"
                : "border-border bg-background hover:bg-muted",
            )}
          >
            {multiple && on ? <Check className="size-4" aria-hidden /> : null}
            <span className="text-left">
              {o.label}
              {o.description ? <span className="block text-xs font-normal opacity-80 in-data-settings:text-sm in-data-settings:text-muted-foreground in-data-settings:opacity-100">{o.description}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Etiket + açıklama + anahtar; tüm satır dokunulabilir. */
export function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-xl border px-4 py-3 in-data-settings:rounded-none in-data-settings:border-0 in-data-settings:px-0 in-data-settings:py-1">
      <span className="min-w-0">
        <span className="block text-sm font-medium in-data-settings:text-base">{label}</span>
        {description ? <span className="block text-xs text-muted-foreground in-data-settings:text-sm">{description}</span> : null}
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
    </label>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
      {message}
    </p>
  );
}

/** Alt kısma sabitlenen birincil eylem çubuğu (tek el kullanımı). */
export function StickyActions({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "no-print kiler-above-nav sticky z-30 -mx-4 mt-6 flex gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80",
        // Ayarlar geniş ekranda iki sütun: düğmeler sağda, ölçülü genişlikte
        "in-data-settings:lg:justify-end in-data-settings:lg:[&>*:last-child]:max-w-72",
        className,
      )}
    >
      {children}
    </div>
  );
}
