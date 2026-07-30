import { lazy, Suspense, useEffect, useState } from "react";

import { Shimmer } from "@/components/skeletons";
import type { JsonValue } from "@/lib/openapi";

const ScalarReference = lazy(async () => {
  const mod = await import("@scalar/api-reference-react");
  await import("@scalar/api-reference-react/style.css");
  return { default: mod.ApiReferenceReact };
});

export function ApiReference({ spec }: { spec: JsonValue }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) return <ReferenceSkeleton />;

  return (
    <div className="border border-border bg-background">
      <Suspense fallback={<ReferenceSkeleton />}>
        <ScalarReference
          configuration={{
            content: spec as object,
            darkMode: true,
            hideDarkModeToggle: true,
            hideClientButton: true,
            layout: "modern",
          }}
        />
      </Suspense>
    </div>
  );
}

function ReferenceSkeleton() {
  return (
    <div className="space-y-3 border border-border bg-surface p-5">
      <Shimmer className="h-4 w-52" />
      <Shimmer className="h-2.5 w-80" />
      <div className="grid gap-3 pt-4 md:grid-cols-2">
        <Shimmer className="h-40" />
        <Shimmer className="h-40" />
      </div>
    </div>
  );
}
