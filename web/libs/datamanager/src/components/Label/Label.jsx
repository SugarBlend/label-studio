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

    // Quick-view arrows are owned by Data Manager, not the image editor.
    // Register before initLabeling creates the editor's capture listeners.
    useEffect(() => {
      if (!isExplorerMode || isLabelStream) return;
      let navigating = false;
      const navigate = async (event) => {
        if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
            event.shiftKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        const target = event.target;
        if (target?.closest?.("input:not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='slider'], [role='combobox']")) return;
        // Ant Design leaves hidden dialogs mounted. Test actual visibility.
        const modalOpen = Array.from(document.querySelectorAll(".modal-ls, .ant-modal-wrap, [role='dialog']")).some(node =>
          node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden" &&
          !node.closest('[aria-hidden="true"]'));
        if (modalOpen) return;
        const wrapper = SDK.lsf;
        const editor = wrapper?.lsf;
        const data = store.dataStore;
        if (!wrapper || !data || editor?.settings?.enableHotkeys === false) return;
        if (editor?.annotationStore?.selected?.isDrawing) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat || navigating || wrapper.frozen || data.loadingItem || editor?.isLoading) return;
        const direction = event.key === "ArrowRight" ? 1 : -1;
        const selectedId = data.selectedId ?? data.selected?.id ?? wrapper.task?.id;
        navigating = true;
        try {
          let index = data.list.findIndex(row => String(row.id) === String(selectedId));
          if (index < 0) return;
          let next = data.list[index + direction];
          if (!next && direction > 0 && data.hasNextPage && !data.loading) {
            await data.fetch({ interaction: "scroll" });
            if (String(data.selectedId) !== String(selectedId)) return;
            index = data.list.findIndex(row => String(row.id) === String(selectedId));
            next = index >= 0 ? data.list[index + 1] : undefined;
          }
          if (!next || String(next.id) === String(selectedId)) return;
          // Match the existing table click behavior. A draft error must be
          // visible, but do not introduce a new await that blocks navigation.
          void wrapper.saveDraft().catch(error => console.error("Could not save draft", error));
          store.startLabeling(next);
        } catch (error) {
          console.error("Could not navigate to adjacent task", error);
        } finally {
          navigating = false;
        }
      };
      document.body.dataset.dmArrowNavigation = "true";
      window.addEventListener("keydown", navigate, true);
      return () => {
        window.removeEventListener("keydown", navigate, true);
        delete document.body.dataset.dmArrowNavigation;
      };
    }, [store, SDK, isExplorerMode, isLabelStream]);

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
