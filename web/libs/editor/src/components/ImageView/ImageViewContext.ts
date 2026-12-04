import { createContext } from "react";

export const ImageViewContext = createContext<{ suggestion: boolean; segmentScale?: number }>({ suggestion: false });

export const ImageViewProvider = ImageViewContext.Provider;
