import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { MAX_MONEY } from "../../shared/finance";
import { formatMoney } from "../../shared/locale";
import { t, useLocale } from "../i18n";
import { Input } from "./ui/primitives";

const wholeRupiah = /^\d*$|^\d{1,3}(?:\.\d{3})+$|^\d{1,3}(?:,\d{3})+$/;

export function readAmount(value: FormDataEntryValue | null) {
  if (value === null) return 0;
  return typeof value === "string" && wholeRupiah.test(value)
    ? Number(value.replace(/[.,]/g, ""))
    : NaN;
}

function selectByDigit(
  input: HTMLInputElement,
  digits: number,
  skipSeparator = false,
) {
  let offset = 0;
  while (offset < input.value.length && digits > 0) {
    if (/\d/.test(input.value[offset])) digits--;
    offset++;
  }
  if (skipSeparator && /[.,]/.test(input.value[offset] ?? "")) offset++;
  input.setSelectionRange(offset, offset);
}

export function Amount({
  value: controlledValue,
  defaultValue,
  onChange,
  min = 1,
  max = MAX_MONEY,
  required = min > 0,
  name,
  disabled,
  "aria-label": label,
}: {
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (digits: string) => void;
  min?: number;
  max?: number;
  required?: boolean;
  name?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const [draft, setDraft] = useState(String(defaultValue || ""));
  const value =
    controlledValue === undefined ? draft : String(controlledValue || "");
  const locale = useLocale();
  const group =
    new Intl.NumberFormat(locale)
      .formatToParts(1000)
      .find(({ type }) => type === "group")?.value ?? ".";
  const formatted = value.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  const input = useRef<HTMLInputElement>(null);
  const nextCaret = useRef<number | null>(null);

  useEffect(() => {
    const form = input.current?.form;
    if (!form || controlledValue !== undefined) return;
    const reset = () => setDraft(String(defaultValue || ""));
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [controlledValue, defaultValue]);

  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    const amount = Number(value);
    field.setCustomValidity(
      value !== "" &&
        (!Number.isSafeInteger(amount) || amount < min || amount > max)
        ? t("ux.amountRange", {
            min: formatMoney(min, locale),
            max: formatMoney(max, locale),
          })
        : "",
    );
    if (nextCaret.current !== null) {
      selectByDigit(field, nextCaret.current);
      nextCaret.current = null;
    }
  }, [value, locale, min, max]);

  function change(event: ChangeEvent<HTMLInputElement>) {
    const field = event.currentTarget;
    const raw = field.value;
    const eventDetails = event.nativeEvent as InputEvent;
    const editing =
      eventDetails.inputType?.startsWith("delete") ||
      (eventDetails.inputType === "insertText" &&
        /^\d+$/.test(eventDetails.data ?? ""));
    // Pasted amounts can use either grouping style. Ambiguous decimals,
    // mixed separators, signs and scientific notation cannot become IDR.
    if (!wholeRupiah.test(raw) && !(editing && /^[\d.,]*$/.test(raw))) return;

    const digits = raw.replace(/[.,]/g, "");
    const next = digits.replace(/^0+(?=\d)/, "");
    const position = Math.max(
      0,
      raw.slice(0, field.selectionStart ?? raw.length).replace(/[.,]/g, "")
        .length -
        (digits.length - next.length),
    );
    if (next === value) {
      field.value = formatted;
      selectByDigit(
        field,
        position,
        eventDetails.inputType === "deleteContentForward",
      );
      return;
    }
    nextCaret.current = position;
    if (controlledValue === undefined) setDraft(next);
    onChange?.(next);
  }

  return (
    <Input
      ref={input}
      type="text"
      inputMode="numeric"
      name={name}
      aria-label={label}
      value={formatted}
      onChange={change}
      placeholder={min === 0 ? "0" : undefined}
      required={required}
      disabled={disabled}
    />
  );
}
