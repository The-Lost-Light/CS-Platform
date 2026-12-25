import { useI18n } from "@modules/i18n";
import { SegmentedControl, type SegmentedOption } from "@shared/ui";
import { FileText, Network } from "lucide-react";

import type { DesignTab } from "../model/types";

export function DesignTabs<T extends string = DesignTab>({
  designTab,
  onChangeDesignTab,
  leadingOptions = [],
  panelId,
}: {
  designTab: T;
  onChangeDesignTab: (tab: T) => void;
  leadingOptions?: readonly SegmentedOption<T>[];
  panelId?: string;
}) {
  const { t } = useI18n();
  return (
    <SegmentedControl
      role="tablist"
      ariaLabel={t("workspace.tabs.design")}
      value={designTab}
      onChange={onChangeDesignTab}
      className="max-w-full flex-wrap shrink-0"
      itemClassName="px-4"
      options={[
        ...leadingOptions,
        {
          value: "readme" as T,
          label: t("c4.designDoc"),
          icon: FileText,
          id: "design-tab-readme",
          ariaControls: panelId ?? "design-panel-readme",
        },
        {
          value: "diagram" as T,
          label: "C4 Model",
          icon: Network,
          id: "design-tab-diagram",
          ariaControls: panelId ?? "design-panel-diagram",
        },
      ]}
    />
  );
}
