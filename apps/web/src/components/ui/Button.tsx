import type { ButtonHTMLAttributes } from "react";
import Link from "next/link";

type Variant = "primary" | "secondary" | "ghost";

export function Button({
  variant = "secondary",
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const v = variant === "primary" ? "ls-btn--primary" : variant === "ghost" ? "ls-btn--ghost" : "";
  return <button type="button" className={`ls-btn ${v} ${className}`} {...rest} />;
}

export function LinkButton({ href, children, variant = "secondary" }: { href: string; children: React.ReactNode; variant?: Variant }) {
  const v = variant === "primary" ? "ls-btn--primary" : variant === "ghost" ? "ls-btn--ghost" : "";
  return (
    <Link className={`ls-btn ${v}`} href={href}>
      {children}
    </Link>
  );
}
