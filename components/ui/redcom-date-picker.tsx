"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { es } from "date-fns/locale";
import { CalendarDays, X, ChevronLeft, ChevronRight, ChevronDown } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type Accent = "indigo" | "teal";

type Props = {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  accent?: Accent;
  surface?: "light" | "dark";
  clearable?: boolean;
  minDate?: string;
  maxDate?: string;
  yearSelection?: boolean;
  inline?: boolean;
  editable?: boolean;
  onInputValidityChange?: (valid: boolean) => void;
  "aria-label"?: string;
};

function parseIsoDate(value?: string) {
  if (!value) return undefined;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;

  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));

  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day)
  ) {
    return undefined;
  }

  return date;
}

function formatIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function numericDate(date: Date) {
  return formatIsoDate(date).split("-").reverse().join("/");
}
function resolveYear(raw: string, currentYear: number) {
  if (raw.length === 4) return Number(raw);
  if (raw.length !== 2) return undefined;
  const year = Math.floor(currentYear / 100) * 100 + Number(raw);
  return year > currentYear ? year - 100 : year;
}
function parseTypedDate(raw: string, currentYear: number) {
  const parts = raw.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/);
  if (!parts) return undefined;
  const year = resolveYear(parts[3], currentYear);
  if (year === undefined) return undefined;
  return parseIsoDate(String(year).padStart(4,"0")+"-"+parts[2].padStart(2,"0")+"-"+parts[1].padStart(2,"0"));
}
function formatDisplayDate(date: Date) {
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function RedcomDatePicker({
  value,
  onChange,
  placeholder = "Seleccionar fecha",
  disabled = false,
  className,
  accent = "indigo",
  surface = "light",
  clearable = true,
  minDate,
  maxDate,
  yearSelection = false,
  inline = false,
  editable = false,
  onInputValidityChange,
  "aria-label": ariaLabel,
}: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [inputError, setInputError] = useState("");
  const errorId = useId();
  const reducedMotion = useReducedMotion();
  const transition = { duration: reducedMotion ? 0 : 0.2, ease: "easeInOut" as const };
  const [direction, setDirection] = useState(0);
  const [view, setView] = useState<"days" | "months" | "years">("days");
  const selected = useMemo(() => parseIsoDate(value), [value]);
  const min = useMemo(() => parseIsoDate(minDate), [minDate]);
  const max = useMemo(() => parseIsoDate(maxDate), [maxDate]);

  const isOutOfRange = (date: Date) => {
    const valueTime = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
    ).getTime();

    if (min) {
      const minTime = new Date(
        min.getFullYear(),
        min.getMonth(),
        min.getDate(),
      ).getTime();
      if (valueTime < minTime) return true;
    }

    if (max) {
      const maxTime = new Date(
        max.getFullYear(),
        max.getMonth(),
        max.getDate(),
      ).getTime();
      if (valueTime > maxTime) return true;
    }

    return false;
  };

  const today = new Date();
  const startMonth = min ?? new Date(today.getFullYear() - 100, 0, 1);
  const endMonth = max ?? new Date(today.getFullYear() + 10, 11, 1);
  const clampMonth = (date: Date) => {
    const month = new Date(date.getFullYear(), date.getMonth(), 1);
    const first = new Date(startMonth.getFullYear(), startMonth.getMonth(), 1);
    const last = new Date(endMonth.getFullYear(), endMonth.getMonth(), 1);
    return month < first ? first : month > last ? last : month;
  };
  const [visibleMonth, setVisibleMonth] = useState(() => clampMonth(selected ?? today));
  const monthOptions = Array.from({ length: 12 }, (_, index) => ({
    value: String(index),
    label: new Intl.DateTimeFormat("es-AR", { month: "long" }).format(new Date(2024, index, 1)),
    disabled: (visibleMonth.getFullYear() === startMonth.getFullYear() && index < startMonth.getMonth()) ||
      (visibleMonth.getFullYear() === endMonth.getFullYear() && index > endMonth.getMonth()),
  }));
  const [yearPage, setYearPage] = useState(() => Math.floor((selected ?? today).getFullYear() / 12) * 12);
  const openPicker = (next: boolean) => {
    if (next) { setDirection(0); setVisibleMonth(clampMonth(selected ?? today)); setView("days"); }
    setOpen(next);
  };
  const navClass = cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-30 motion-reduce:transition-none", surface === "dark" ? "hover:bg-white/10" : "hover:bg-slate-100");
  const choiceClass = cn("rounded-lg py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-30 motion-reduce:transition-none", surface === "dark" ? "hover:bg-white/10" : "hover:bg-slate-100");
  const move = (direction: number) => {
    setDirection(direction);
    if (view === "years") setYearPage(y => y + direction * 12);
    else setVisibleMonth(clampMonth(new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + direction * (view === "months" ? 12 : 1), 1)));
  };
  const atLimit = (direction: number) => view === "years"
    ? direction < 0 ? yearPage <= startMonth.getFullYear() : yearPage + 11 >= endMonth.getFullYear()
    : view === "months" ? direction < 0 ? visibleMonth.getFullYear() <= startMonth.getFullYear() : visibleMonth.getFullYear() >= endMonth.getFullYear()
    : direction < 0 ? visibleMonth.getTime() <= clampMonth(startMonth).getTime() : visibleMonth.getTime() >= clampMonth(endMonth).getTime();
  const todayDisabled = isOutOfRange(today);
  const editableInline = editable && inline;
  const inputText = draft ?? (selected ? numericDate(selected) : "");
  const typed = draft === null ? selected : parseTypedDate(draft,today.getFullYear());
  const calendarSelection = editableInline && draft !== null ? (typed && !isOutOfRange(typed) ? typed : undefined) : selected;
  const commitDate = (date?: Date) => {
    setDraft(null); setInputError(""); onInputValidityChange?.(true);
    onChange(date ? formatIsoDate(date) : "");
  };
  const updateDraft = (raw: string) => {
    setDraft(raw); setOpen(true); setView("days"); setDirection(0);
    if (!raw.trim() && clearable) {
      setInputError(""); onInputValidityChange?.(true); onChange(""); return;
    }
    const parts = raw.trim().match(/^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{0,4}))?$/);
    if (parts) {
      const month = Number(parts[2]);
      const year = resolveYear(parts[3] ?? "",today.getFullYear()) ?? visibleMonth.getFullYear();
      if (month >= 1 && month <= 12 && year >= startMonth.getFullYear() && year <= endMonth.getFullYear()) {
        setVisibleMonth(clampMonth(new Date(year,month-1,1)));
      }
    }
    const date = parseTypedDate(raw,today.getFullYear());
    const valid = Boolean(date && !isOutOfRange(date));
    onInputValidityChange?.(valid);
    setInputError(valid ? "" : date ? "La fecha está fuera del período permitido." : "Ingresá una fecha válida (DD/MM/AAAA).");
    if (date && valid) onChange(formatIsoDate(date));
  };
  const finishTyping = () => {
    const date = parseTypedDate(inputText,today.getFullYear());
    if ((date && !isOutOfRange(date)) || (!inputText.trim() && clearable)) setDraft(null);
  };
  const accentClasses =
    accent === "teal"
      ? {
          trigger:
            "hover:border-teal-300 hover:bg-teal-50/40 focus-visible:border-teal-600 focus-visible:ring-teal-600/10 data-[state=open]:border-teal-600 data-[state=open]:ring-teal-600/10",
          icon: "bg-teal-50 text-teal-700",
          selected: "bg-teal-600 text-white hover:bg-teal-600 hover:text-white",
        }
      : {
          trigger:
            "hover:border-indigo-300 hover:bg-indigo-50/40 focus-visible:border-indigo-600 focus-visible:ring-indigo-600/10 data-[state=open]:border-indigo-600 data-[state=open]:ring-indigo-600/10",
          icon: "bg-indigo-50 text-indigo-700",
          selected: "bg-indigo-600 text-white hover:bg-indigo-600 hover:text-white",
        };

  const trigger = (
        <button
          type="button"
          disabled={disabled}
          aria-expanded={open}
          onClick={inline ? () => openPicker(!open) : undefined}
          aria-label={ariaLabel}
          className={cn(
            "group flex h-11 w-full items-center justify-between gap-3 rounded-2xl border px-3 text-left text-sm font-medium outline-none transition-[border-color,background-color,box-shadow] duration-200 motion-reduce:transition-none focus-visible:ring-4 data-[state=open]:ring-4 disabled:cursor-not-allowed disabled:opacity-50",
            surface === "dark"
              ? "border-white/10 bg-white/[0.04] text-[#f5f5f7] shadow-none disabled:bg-white/[0.03] disabled:text-white/[0.65]"
              : "border-slate-200 bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,.04)] disabled:bg-slate-100 disabled:text-slate-400",
            accentClasses.trigger,
            className,
          )}
        >
          <span className={cn("truncate", !selected && (surface === "dark" ? "text-white/[0.65]" : "text-slate-400"))}>
            {selected ? formatDisplayDate(selected) : placeholder}
          </span>
          <span
            className={cn(
              "grid h-7 w-7 shrink-0 place-items-center rounded-xl",
              surface === "dark"
                ? "bg-[#0a84ff]/[0.15] text-[#5ac8fa]"
                : accentClasses.icon,
            )}
          >
            <CalendarDays className="h-4 w-4" />
          </span>
        </button>
  );
  const editableTrigger = (
    <div>
      <div className={cn("flex h-11 w-full items-center gap-2 rounded-xl border px-3 transition-colors duration-200 motion-reduce:transition-none focus-within:ring-2 focus-within:ring-slate-300",surface === "dark" ? "border-white/10 bg-white/[0.04]" : "border-slate-200 bg-white",inputError && "border-rose-400",className)}>
        <input type="text" autoComplete="off" maxLength={10} disabled={disabled} aria-label={ariaLabel ?? "Fecha"} aria-invalid={Boolean(inputError)} aria-describedby={inputError ? errorId : undefined} placeholder="DD/MM/AAAA" value={inputText}
          onFocus={() => { if (!open) { setView("days"); setVisibleMonth(clampMonth(calendarSelection ?? today)); setOpen(true); } }}
          onChange={event => updateDraft(event.target.value)} onBlur={finishTyping}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); finishTyping(); if (!inputError) setOpen(false); } else if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); } }}
          className="min-w-0 flex-1 bg-transparent text-sm font-medium tabular-nums outline-none placeholder:text-slate-400 disabled:opacity-50" />
        <button type="button" disabled={disabled} aria-label={open ? "Cerrar calendario" : "Abrir calendario"} aria-expanded={open} onClick={() => { if (open) setOpen(false); else { setView("days"); setVisibleMonth(clampMonth(calendarSelection ?? visibleMonth)); setOpen(true); } }} className={cn(navClass,accentClasses.icon)}><CalendarDays className="h-4 w-4" /></button>
      </div>
      {inputError && <p id={errorId} role="status" className="mt-1 text-xs text-rose-600">{inputError}</p>}
    </div>
  );
  const viewKey = view === "years" ? `years-${yearPage}` : view === "months" ? `months-${visibleMonth.getFullYear()}` : `days-${visibleMonth.getFullYear()}-${visibleMonth.getMonth()}`;
  const panel = (
    <div className="w-full min-w-0">
      {yearSelection && <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-1">
        <button type="button" aria-label={view === "years" ? "Años anteriores" : view === "months" ? "Año anterior" : "Mes anterior"} className={navClass} disabled={atLimit(-1)} onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" className={cn(choiceClass,"flex items-center gap-1 px-3 capitalize")} onClick={() => { setDirection(0); if (view === "days") setView("months"); else if (view === "months") { setYearPage(Math.floor(visibleMonth.getFullYear() / 12) * 12); setView("years"); } else setView("days"); }} aria-label={view === "days" ? "Elegir mes y año" : view === "months" ? "Elegir año" : "Volver a días"}>
          {view === "days" ? new Intl.DateTimeFormat("es-AR", {month:"long",year:"numeric"}).format(visibleMonth) : view === "months" ? visibleMonth.getFullYear() : yearPage + " – " + (yearPage + 11)} <ChevronDown className="h-4 w-4" />
        </button>
        <button type="button" aria-label={view === "years" ? "Años siguientes" : view === "months" ? "Año siguiente" : "Mes siguiente"} className={navClass} disabled={atLimit(1)} onClick={() => move(1)}><ChevronRight className="h-4 w-4" /></button>
      </div>}
      <motion.div layout={reducedMotion ? false : "size"} transition={transition} className="relative overflow-hidden">
        <motion.div key={yearSelection ? viewKey : "calendar"} initial={reducedMotion ? false : {opacity:0,x:direction*8,y:direction===0?4:0}} animate={{opacity:1,x:0,y:0}} transition={transition}>
      {yearSelection && view === "months" && <div className="grid grid-cols-3 gap-1 px-2 py-3">
        {monthOptions.map(option => <button key={option.value} type="button" disabled={option.disabled} aria-pressed={Number(option.value) === visibleMonth.getMonth()} className={cn(choiceClass,"capitalize",Number(option.value) === visibleMonth.getMonth() && "bg-slate-800 text-white hover:bg-slate-700")} onClick={() => { setDirection(0); setVisibleMonth(clampMonth(new Date(visibleMonth.getFullYear(),Number(option.value),1))); setView("days"); }}>{option.label.slice(0,3)}</button>)}
      </div>}
      {yearSelection && view === "years" && <div className="grid grid-cols-3 gap-1 px-2 py-3">
        {Array.from({length:12},(_,i)=>yearPage+i).map(year=><button key={year} type="button" disabled={year < startMonth.getFullYear() || year > endMonth.getFullYear()} aria-pressed={year === visibleMonth.getFullYear()} className={cn(choiceClass,"tabular-nums",year === visibleMonth.getFullYear() && "bg-slate-800 text-white hover:bg-slate-700")} onClick={()=>{setDirection(0);setVisibleMonth(clampMonth(new Date(year,visibleMonth.getMonth(),1)));setView("months");}}>{year}</button>)}
      </div>}
      {(!yearSelection || view === "days") &&
        <Calendar
          locale={es}
          weekStartsOn={1}
          mode="single"
          selected={calendarSelection}
          onSelect={(date) => {
            if (!date || isOutOfRange(date)) return;
            commitDate(date);
            setOpen(false);
          }}
          disabled={[
            ...(min ? [{ before: min }] : []),
            ...(max ? [{ after: max }] : []),
          ]}
          defaultMonth={selected}
          captionLayout="label"
          hideNavigation={yearSelection}
          month={yearSelection ? visibleMonth : undefined}
          onMonthChange={yearSelection ? date => setVisibleMonth(clampMonth(date)) : undefined}
          animate={!yearSelection && !reducedMotion}
          startMonth={yearSelection ? startMonth : undefined}
          endMonth={yearSelection ? endMonth : undefined}
          className={cn(
            "[--rdp-animation_duration:0.2s] [&_[data-day]]:transition-colors [&_[data-day]]:duration-200 motion-reduce:[&_[data-day]]:transition-none",
            surface === "dark"
              ? "bg-transparent text-[#f5f5f7] [--cell-size:2.15rem] [&_[data-day]]:text-white/[0.84] [&_[data-day]:hover]:bg-white/[0.08] [&_[data-day]:hover]:text-white [&_[data-day][data-selected-single=true]]:bg-[#0a84ff] [&_[data-day][data-selected-single=true]]:text-white"
              : yearSelection ? "w-full bg-transparent p-2 [&_[data-day]]:mx-auto [&_[data-day]]:h-9 [&_[data-day]]:w-9 [&_[data-day]]:min-w-0 [&_[data-day]]:rounded-lg" : "bg-transparent",
          )}
          classNames={{
            ...(yearSelection ? {root:"w-full", months:"w-full", month:"w-full", nav:"hidden", month_grid:"w-full table-fixed border-collapse", weekdays:"table-row", week:"table-row"} : {}),
            month_caption:
              yearSelection ? "hidden" : surface === "dark"
                ? "flex h-[--cell-size] w-full items-center justify-center px-[--cell-size] text-sm font-medium text-white/[0.90]"
                : undefined,
            caption_label:
              surface === "dark"
                ? "select-none text-sm font-medium text-white/[0.90]"
                : undefined,
            weekday:
              yearSelection ? cn("w-[14.285%] py-2 text-center text-xs font-medium",surface === "dark" ? "text-white/65" : "text-slate-500") : surface === "dark"
                ? "flex-1 select-none rounded-md text-[0.78rem] font-normal text-white/[0.65]"
                : undefined,
            day:
              yearSelection ? "group/day h-9 p-0 text-center" : surface === "dark"
                ? "group/day relative aspect-square h-full w-full select-none p-0 text-center text-white/[0.84]"
                : undefined,
            today:
              surface === "dark"
                ? "rounded-lg bg-white/[0.07] text-white"
                : "rounded-lg bg-slate-100 text-slate-950",
            outside:
              surface === "dark"
                ? "text-white/[0.42] aria-selected:text-white/[0.65]"
                : undefined,
            disabled:
              surface === "dark"
                ? "text-white/[0.35] opacity-40"
                : undefined,
            button_previous:
              surface === "dark"
                ? "h-[--cell-size] w-[--cell-size] select-none rounded-lg border border-white/[0.08] bg-white/[0.04] p-0 text-white/[0.78] hover:bg-white/[0.08] hover:text-white"
                : undefined,
            button_next:
              surface === "dark"
                ? "h-[--cell-size] w-[--cell-size] select-none rounded-lg border border-white/[0.08] bg-white/[0.04] p-0 text-white/[0.78] hover:bg-white/[0.08] hover:text-white"
                : undefined,
            selected:
              surface === "dark"
                ? "rounded-lg bg-[#0a84ff] text-white"
                : accentClasses.selected,
          }}
        />}
        </motion.div>
      </motion.div>

        <div className={cn(
          "flex items-center justify-between border-t px-2 pb-1 pt-2",
          surface === "dark" ? "border-white/10" : "border-slate-100",
        )}>
          <button
            type="button"
            onClick={() => {
              if (todayDisabled) return;
              commitDate(today);
              setOpen(false);
            }}
            disabled={todayDisabled}
            className={cn(
              "rounded-xl px-3 py-2 text-xs font-medium transition-colors duration-200 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-40",
              surface === "dark"
                ? "text-white/[0.80] hover:bg-white/[0.06] hover:text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-950",
            )}
          >
            Hoy
          </button>

          {clearable ? (
            <button
              type="button"
              onClick={() => {
                commitDate();
                setOpen(false);
              }}
              disabled={!value && !draft}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors duration-200 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-[0.40]",
                surface === "dark"
                  ? "text-white/[0.75] hover:bg-white/[0.06] hover:text-white"
                  : "text-slate-500 hover:bg-rose-50 hover:text-rose-600",
              )}
            >
              <X className="h-3.5 w-3.5" />
              Limpiar
            </button>
          ) : null}
        </div>
    </div>
  );
  if (inline) return <div>{editableInline ? editableTrigger : trigger}<AnimatePresence initial={false}>{open && <motion.div key="inline-calendar" initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}} transition={transition} className="overflow-hidden"><div className={cn("mt-2 rounded-xl border p-2",surface === "dark" ? "border-white/10 bg-[#1c1c1e]" : "border-slate-200 bg-white")}>{panel}</div></motion.div>}</AnimatePresence></div>;
  return <Popover open={open} onOpenChange={openPicker}><PopoverTrigger asChild>{trigger}</PopoverTrigger><PopoverContent align="start" sideOffset={8} className={cn("z-[240] w-[320px] max-w-[calc(100vw-1.5rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-2xl border p-2 duration-200 motion-reduce:animate-none",surface === "dark" ? "border-white/10 bg-[#1c1c1e]" : "border-slate-200 bg-white")}>{panel}</PopoverContent></Popover>;
}
