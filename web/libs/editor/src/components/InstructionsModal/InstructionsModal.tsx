import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { Modal } from "antd";
import { sanitizeHtml } from "../../utils/html";
import { attachInstructionMedia } from "./instructionMedia";

export const InstructionsModal = ({
  title,
  children,
  visible,
  onCancel,
}: {
  title: string;
  children: React.ReactNode;
  visible: boolean;
  onCancel: () => void;
}) => {
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const html = useMemo(() => typeof children === "string" ? sanitizeHtml(children) : null, [children]);
  // Ant Design mounts modal content through a portal, potentially after the
  // parent effect has fired. Observe the actual mounted content node.
  useEffect(() => {
    if (!visible || html === null || !content) return;
    return attachInstructionMedia(content);
  }, [visible, html, content]);

  return (
    <Modal title="" open={visible} maskClosable footer={null} closable onCancel={onCancel}
      width="min(1600px, 94vw)"
      style={{ top: "4vh", maxWidth: "94vw", padding: 0 }}
      bodyStyle={{ overflow: "auto", maxHeight: "88vh", padding: 0 }}>
      <h2 style={{ position: "sticky", top: 0, zIndex: 2, background: "white",
        padding: "20px 24px", margin: 0, fontWeight: 400, fontSize: 24 }}>
        {title}
      </h2>
      <div style={{ padding: "0 24px 24px", overflowWrap: "anywhere" }}>
        {html !== null ? (
          <div ref={setContent} dangerouslySetInnerHTML={{ __html: html }} />
        ) : children}
      </div>
    </Modal>
  );
};
