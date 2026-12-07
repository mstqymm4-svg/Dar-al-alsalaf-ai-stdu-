import { useState } from "react";
import DarAlUloomSplash from "@/components/splash/DarAlUloomSplash";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";

// Preview page so you can test the 5-phase Splash animation repeatedly.
export default function SplashPreview() {
  const t = useT();
  const [key, setKey] = useState(0);
  const [stopped, setStopped] = useState(false);

  return (
    <div className="relative min-h-screen bg-[#080D11]">
      {!stopped && (
        <DarAlUloomSplash
          key={key}
          previewMode={true}
          onComplete={() => setKey((k) => k + 1)}
        />
      )}

      <div className="fixed bottom-6 left-1/2 z-[1000000000] flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/80 px-4 py-2 text-white shadow-lg border border-white/10">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setStopped(false);
            setKey((k) => k + 1);
          }}
        >
          ▶ {t.splashRestartBtn}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-white hover:text-white"
          onClick={() => setStopped(true)}
        >
          ⏸ {t.splashStopBtn}
        </Button>
      </div>
    </div>
  );
}