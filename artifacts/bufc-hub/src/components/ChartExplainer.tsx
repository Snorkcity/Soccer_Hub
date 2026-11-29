import * as React from "react";
import { Info, X } from "lucide-react";
import { CardTitle } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fallbackChartExplanation, getChartExplanation, type ChartExplanation } from "@/lib/chart-explainers";
import { cn } from "@/lib/utils";

export function ChartExplainer({ title, content, description, explanation, className }: {
  title: string; content?: string; description?: string; explanation?: ChartExplanation; className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  // Opt-in: popovers opened from inside a .report-scope root keep that palette across the portal.
  const [scoped, setScoped] = React.useState(false);
  const help = explanation ?? getChartExplanation(title) ?? fallbackChartExplanation(title, description);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <button type="button" aria-label={`About ${title}`} title={`About ${title}`}
        className={cn("inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden", className)}
        onClick={e => { e.stopPropagation(); setScoped(!!e.currentTarget.closest(".report-scope")); }} onKeyDown={e => { e.stopPropagation(); setScoped(!!e.currentTarget.closest(".report-scope")); }} data-chart-explainer={title}>
        <Info aria-hidden="true" className="h-4 w-4" />
      </button>
    </PopoverTrigger>
    <PopoverContent role="dialog" aria-labelledby={id} align="end" collisionPadding={16}
      className={cn(scoped && "report-scope", "w-[min(24rem,calc(100vw-2rem))] max-h-[70svh] overflow-y-auto overscroll-contain text-sm font-normal leading-relaxed")}
      style={{ maxHeight: "min(70svh, var(--radix-popover-content-available-height, 70svh))" }}
      onClick={e => e.stopPropagation()}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <p id={id} className="font-semibold">{title}</p>
        <button type="button" aria-label="Close chart explanation" onClick={() => setOpen(false)}
          className="-mr-2 -mt-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-3">
        <section><p className="mb-1 font-semibold">What this shows</p><p>{content || help.shows}</p></section>
        <section><p className="mb-1 font-semibold">How to read it</p><p>{help.read}</p></section>
        <section><p className="mb-1 font-semibold">Keep in mind</p><p className="text-muted-foreground">{help.caution}</p></section>
      </div>
    </PopoverContent>
  </Popover>;
}

function nodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  return React.isValidElement<{ children?: React.ReactNode }>(node) ? nodeText(node.props.children) : "";
}

/** Opt-in title for analytics pages; unrelated card headings remain unchanged. */
export const ChartInfoTitle = React.forwardRef<HTMLParagraphElement, React.ComponentPropsWithoutRef<typeof CardTitle>>(
  ({ children, className, ...props }, ref) => {
    const title = nodeText(children).replace(/\s+/g, " ").trim();
    const help = getChartExplanation(title);
    if (!help) return <CardTitle ref={ref} className={cn("text-lg", className)} {...props}>{children}</CardTitle>;
    return <CardTitle ref={ref} className={cn("flex items-start justify-between gap-2 text-lg", className)} {...props}>
      <span className="min-w-0 flex flex-1 flex-wrap items-center gap-2">{children}</span>
      <ChartExplainer title={title} explanation={help} className="-my-2 -mr-2" />
    </CardTitle>;
  },
);
ChartInfoTitle.displayName = "ChartInfoTitle";
