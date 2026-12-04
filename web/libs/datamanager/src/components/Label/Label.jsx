import { inject } from "mobx-react";
import { observer } from "mobx-react-lite";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { IconChevronDown, IconChevronLeft, IconGearNewUI } from "@humansignal/icons";
import { cn } from "../../utils/bem";
import { Button } from "@humansignal/ui";
import { FieldsButton } from "../Common/FieldsButton";
import { Icon } from "../Common/Icon/Icon";
import { Resizer } from "../Common/Resizer/Resizer";
import { Space } from "../Common/Space/Space";
import { DataView } from "../MainView";
import "./Label.scss";

// Todo: consider renaming this file to something like LabelingWrapper as it is not a Label component
const LabelingHeader = ({ SDK, onClick, isExplorerMode }) => {
  return (
    <div className={cn("label-view").elem("header").mod({ labelStream: !isExplorerMode }).toClassName()}>
      <Space size="large">
        {SDK.interfaceEnabled("backButton") && (
          <Button
            icon={<IconChevronLeft style={{ marginRight: 4, fontSize: 16 }} />}
            type="link"
            onClick={onClick}
            style={{ fontSize: 18, padding: 0, color: "black" }}
          >
            Back
          </Button>
        )}

        {isExplorerMode ? (
          <FieldsButton
            wrapper={FieldsButton.Checkbox}
            icon={<Icon icon={IconGearNewUI} />}
            trailingIcon={<Icon icon={IconChevronDown} />}
            title={"Fields"}
          />
        ) : null}
      </Space>
    </div>
  );
};

const injector = inject(({ store }) => {
  return {
    store,
    loading: store?.loadingData,
  };
});

/**
 * @param {{store: import("../../stores/AppStore").AppStore}} param1
 */
export const Labeling = injector(
  observer(({ store, loading }) => {
    const lsfRef = useRef();
    const SDK = store?.SDK;
    const view = store?.currentView;
    const { isExplorerMode } = store;

    const isLabelStream = useMemo(() => {
      return SDK.mode === "labelstream";
    }, []);

    const closeLabeling = useCallback(() => {
      delete document.body.dataset.lsfLabeling;
      store.closeLabeling();
    }, [store]);

    const initLabeling = useCallback(() => {
      if (!SDK.lsf) SDK.initLSF(lsfRef.current);
      SDK.startLabeling();
      // Signal that labeling is active so DM shortcuts yield to editor hotkeys.
      // This is read by useShortcut() in hotkeys.ts.
      document.body.dataset.lsfLabeling = "true";
    }, []);

    useEffect(() => {
      if (!isLabelStream) SDK.on("taskSelected", initLabeling);

      return () => {
        if (!isLabelStream) SDK.off("taskSelected", initLabeling);
      };
    }, []);

    useEffect(() => {
      if ((!SDK.lsf && store.dataStore.selected) || isLabelStream) {
        initLabeling();
      }
    }, []);

    useEffect(() => {
      return () => {
        SDK.destroyLSF();
        delete document.body.dataset.lsfLabeling;
      };
    }, []);

    // Track which panel the user last interacted with via a data attribute
    // on document.body. When the attribute is "true", DM shortcuts (shift+left
    // to close labeling, etc.) yield so that editor hotkeys (TimeSeries pan,
    // region grow) take priority. Clicking on the DM table clears the flag
    // so DM shortcuts resume working.
    //
    // This replaces a focus-based approach that couldn't work because clicking
    // on canvas/SVG elements never moves document.activeElement away from body.
    useEffect(() => {
      const container = lsfRef.current;
      if (!container) return;

      const handleContainerPointerDown = () => {
        document.body.dataset.lsfLabeling = "true";
      };

      // When the user clicks outside the LSF container (e.g. the DM table),
      // clear the flag so DM shortcuts work again.
      const handleDocumentPointerDown = (e) => {
        if (!container.contains(e.target)) {
          document.body.dataset.lsfLabeling = "false";
        }
      };

      container.addEventListener("pointerdown", handleContainerPointerDown);
      document.addEventListener("pointerdown", handleDocumentPointerDown);

      return () => {
        container.removeEventListener("pointerdown", handleContainerPointerDown);
        document.removeEventListener("pointerdown", handleDocumentPointerDown);
        delete document.body.dataset.lsfLabeling;
      };
    }, []);

    // Quick-view navigation follows the filtered/sorted Data Manager list,
    // not the editor's annotation/task history.
    useEffect(() => {
      if (!isExplorerMode || isLabelStream) return;
      let navigating = false;
      const navigate = async (event) => {
        if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey ||
            event.metaKey || event.shiftKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        if (event.target?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='slider'], [role='combobox'], [role='dialog']")) return;
        if (document.querySelector('.modal-ls.visible, .modal-ls.appear, .ant-modal-wrap:not([style*="display: none"])')) return;
        const editor = SDK.lsf;
        const data = store.dataStore;
        if (!editor || !data?.selected || editor.store?.settings?.enableHotkeys === false) return;
        if (editor.store?.annotationStore?.selected?.isDrawing) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat || navigating || data.isLoading || store.loadingData) return;
        const direction = event.key === "ArrowRight" ? 1 : -1;
        const selectedId = data.selected.id;
        navigating = true;
        try {
          let index = data.list.findIndex(row => row.id === selectedId);
          if (index < 0) return;
          let next = data.list[index + direction];
          if (!next && direction > 0 && data.hasNextPage && !data.loading) {
            await data.fetch();
            if (data.selected?.id !== selectedId) return;
            index = data.list.findIndex(row => row.id === selectedId);
            next = index >= 0 ? data.list[index + 1] : undefined;
          }
          if (!next || next.id === selectedId) return;
          // Use exactly the same save/start path as clicking a table row.
          await editor.saveDraft();
          if (data.selected?.id !== selectedId) return;
          store.startLabeling(next);
        } catch (error) {
          console.error("Could not navigate to adjacent task", error);
        } finally {
          navigating = false;
        }
      };
      // Window capture runs before editor keyboard handlers registered on mount.
      window.addEventListener("keydown", navigate, true);
      return () => window.removeEventListener("keydown", navigate, true);
    }, [store, SDK, isExplorerMode, isLabelStream]);

    const onResize = useCallback((width) => {
      view.setLabelingTableWidth(width);
      // trigger resize events inside LSF
      window.dispatchEvent(new Event("resize"));
    }, []);

    return (
      <div className={cn("label-view").mod({ loading }).toClassName()}>
        {SDK.interfaceEnabled("labelingHeader") && (
          <LabelingHeader SDK={SDK} onClick={closeLabeling} isExplorerMode={isExplorerMode} />
        )}

        <div className={cn("label-view").elem("content").toClassName()}>
          {isExplorerMode && (
            <div className={cn("label-view").elem("table").toClassName()}>
              <Resizer
                className={cn("label-view").elem("dataview").toClassName()}
                minWidth={202}
                showResizerLine={false}
                type={"quickview"}
                maxWidth={window.innerWidth * 0.35}
                initialWidth={view.labelingTableWidth} // hardcoded as in main-menu-trigger
                onResizeFinished={onResize}
                style={{ display: "flex", flex: 1, width: "100%" }}
              >
                <DataView />
              </Resizer>
            </div>
          )}

          <div
            className={cn("label-view")
              .elem("lsf-wrapper")
              .mod({ mode: isExplorerMode ? "explorer" : "labeling" })
              .toClassName()}
          >
            <div
              ref={lsfRef}
              id="label-studio-dm"
              className={cn("label-view").elem("lsf-container").toClassName()}
              key="label-studio"
            />
          </div>
        </div>
      </div>
    );
  }),
);
