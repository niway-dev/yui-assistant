import type { ReactNode } from "react";

export function PageHeading({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="yd-heading">
      <h1 id={id}>{title}</h1>
      {children ? <p>{children}</p> : null}
    </div>
  );
}
