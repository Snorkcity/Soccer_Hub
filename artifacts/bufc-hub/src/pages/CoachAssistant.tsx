import { useAssistant } from "@/contexts/AssistantContext";
import { CoachAssistantChat } from "@/components/assistant/CoachAssistantChat";
import { Bot, PanelRight, RotateCcw } from "lucide-react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { useLeagueModules } from "@/hooks/useLeagueModules";
import { NoAccess } from "@/components/NoAccess";

// Coach Assistant is a paid add-on: shown only with the "assistant" module in some league.
export default function CoachAssistant() {
  const { isSuperadmin, hasModuleAnywhere, ready } = useLeagueModules();
  if (ready && !isSuperadmin && !hasModuleAnywhere("assistant")) return <NoAccess />;
  if (!ready) return null;
  return <CoachAssistantInner />;
}

function CoachAssistantInner() {
  const { messages, reset, setVisible, returnPathRef } = useAssistant();
  const [, setLocation] = useLocation();
  const backToPanel = () => {
    setVisible(true);
    setLocation(returnPathRef.current);
  };

  return (
    <div className="flex min-h-0 w-full max-w-4xl flex-1 flex-col self-center">
      {/* Header */}
      <div className="flex shrink-0 flex-col-reverse gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Bot className="h-6 w-6 text-primary" /> Coach Assistant
          </h1>
          <p className="text-sm text-muted-foreground">
            Answers come straight from the Belconnen development curriculum — coach packs, session plans and the framework library (U11 to 16+).
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {messages.length > 0 && (
            <Button variant="ghost" size="sm" onClick={reset}>
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> New chat
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={backToPanel}>
            <PanelRight className="h-3.5 w-3.5 mr-1.5" />
            <span className="md:hidden">Back to page</span>
            <span className="hidden md:inline">Back to side panel</span>
          </Button>
        </div>
      </div>

      <CoachAssistantChat variant="full" />
    </div>
  );
}
