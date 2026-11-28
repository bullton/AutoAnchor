import type { ReactNode } from "react";
import { AbsoluteFill } from "remotion";

export const Frame = ({
  children,
  align = "flex-start",
  textAlign = "left",
}: {
  children: ReactNode;
  align?: "flex-start" | "center";
  textAlign?: "left" | "center";
}) => (
  <AbsoluteFill
    style={{
      padding: "150px 96px 340px",
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      alignItems: align,
      textAlign,
    }}
  >
    {children}
  </AbsoluteFill>
);
