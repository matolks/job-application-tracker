import { useEffect, useState } from "react";
import { loadLogo, logoDomain } from "./logo";
import type { JobApplication } from "./types";

function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function hue(name: string): number {
  let hash = 0;
  for (const char of name.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 360;
}

type Props = { app: Pick<JobApplication, "companyName" | "link" | "website"> };

export function CompanyLogo({ app }: Props) {
  const domain = logoDomain(app);
  const [logo, setLogo] = useState<{ domain: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!domain) return;
    let ignore = false;
    loadLogo(domain).then((url) => {
      if (!ignore) setLogo({ domain, url });
    });
    return () => {
      ignore = true;
    };
  }, [domain]);

  const url = logo && logo.domain === domain ? logo.url : null;
  if (url) {
    return (
      <span className="company-logo company-logo--image" aria-hidden>
        <img src={url} alt="" draggable={false} />
      </span>
    );
  }
  const h = hue(app.companyName);
  return (
    <span
      className="company-logo company-logo--initials"
      aria-hidden
      style={{ background: `hsl(${h} 32% 90%)`, color: `hsl(${h} 35% 32%)` }}
    >
      {initials(app.companyName)}
    </span>
  );
}
