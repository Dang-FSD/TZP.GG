import { Link } from "react-router-dom";
import {
  BookOpen,
  Code2,
  GraduationCap,
  HeartHandshake,
  Instagram,
  Mail,
  MessageCircle,
  MessageSquareHeart,
  Share2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { SITE_LINKS } from "../config/siteLinks";
import { useI18n } from "../i18n";

function isPlaceholderLink(url: string): boolean {
  return url.includes("your-invite") || url.includes("your-") || url.includes("placeholder");
}

export function Footer() {
  const { t } = useI18n();

  const showDiscord = !isPlaceholderLink(SITE_LINKS.discord);

  const socialLinks = [
    { label: "Email (Gmail)", href: `mailto:${SITE_LINKS.email}`, icon: <Mail className="h-4 w-4" /> },
    ...(showDiscord
      ? [{ label: "Discord", href: SITE_LINKS.discord, icon: <MessageCircle className="h-4 w-4" /> }]
      : []),
    { label: "Reddit", href: SITE_LINKS.reddit, icon: <Share2 className="h-4 w-4" /> },
    { label: "Instagram", href: SITE_LINKS.instagram, icon: <Instagram className="h-4 w-4" /> },
    { label: "GitHub", href: SITE_LINKS.github, icon: <Code2 className="h-4 w-4" /> },
  ];

  return (
    <footer className="mt-16 border-t border-slate-800/80 bg-[#070b13]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-sky-500 via-indigo-500 to-purple-600 text-[11px] font-black text-white">
                TZP
              </div>
              <span className="text-base font-extrabold tracking-tight text-white">
                TZP<span className="text-sky-400">.GG</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                <ShieldCheck className="h-3 w-3" />
                {t("common.wardenSafe")}
              </span>
            </div>
            <p className="max-w-md text-xs text-slate-400">{t("footer.tagline")}</p>
          </div>

          <div className="flex flex-col items-start gap-3 lg:items-end">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-slate-300">
              <Link to="/academy" className="inline-flex items-center gap-1.5 hover:text-sky-300">
                <BookOpen className="h-3.5 w-3.5 text-sky-400" />
                {t("footer.academy")}
              </Link>
              <Link to="/demo" className="inline-flex items-center gap-1.5 hover:text-emerald-300">
                <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                {t("footer.demo")}
              </Link>
              <Link to="/coaching" className="inline-flex items-center gap-1.5 hover:text-purple-300">
                <GraduationCap className="h-3.5 w-3.5 text-purple-400" />
                {t("nav.coaching")}
              </Link>
              <Link
                to="/about#contact"
                className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200"
              >
                <MessageSquareHeart className="h-3.5 w-3.5" />
                {t("footer.coachFeedback")}
              </Link>
              <Link to="/about" className="inline-flex items-center gap-1.5 hover:text-white">
                <HeartHandshake className="h-3.5 w-3.5 text-slate-400" />
                {t("footer.aboutCredits")}
              </Link>
            </div>

            {/* Social & Direct Contact Icon Strip */}
            <div className="flex flex-wrap items-center gap-2">
              {socialLinks.map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  target={s.href.startsWith("mailto:") ? undefined : "_blank"}
                  rel={s.href.startsWith("mailto:") ? undefined : "noopener noreferrer"}
                  title={s.label}
                  aria-label={s.label}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/80 text-slate-400 transition hover:border-sky-500/50 hover:bg-slate-800 hover:text-white"
                >
                  {s.icon}
                </a>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-4 text-[11px] text-slate-500">
          <span>
            © {new Date().getFullYear()} TZP.GG · {t("footer.openSource")}
          </span>
          <span>{t("footer.wardenNote")}</span>
        </div>
      </div>
    </footer>
  );
}
