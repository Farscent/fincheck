import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Wallet,
} from "lucide-react";
import { allocate } from "../../shared/finance";
import { t } from "../i18n";
import { Link } from "../routes";
import { Logo } from "./Logo";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { money } from "./UX";
import { api } from "../api";

export function PublicLayout({
  children,
  onboarding = false,
}: {
  children: ReactNode;
  onboarding?: boolean;
}) {
  return (
    <div className="studio-public">
      <a className="studio-skip skip-link" href="#public-main">
        {t("studio.skip")}
      </a>
      <header className="studio-public-header">
        <Link href="/" className="studio-public-brand">
          <Logo />
        </Link>
        <div>
          {!onboarding && (
            <Link href="/demo" className="studio-public-demo">
              {t("demo.try")}
            </Link>
          )}
          {!onboarding && <LanguageSwitcher />}
        </div>
      </header>
      <main id="public-main" tabIndex={-1}>
        {children}
      </main>
      <footer className="studio-public-foot">
        <Logo />
        <p>{t("ui.planning_records_not_a_bank_balance")}</p>
      </footer>
    </div>
  );
}
const receipt = 3_000_000;
const example = allocate(
  {
    profile: {
      name: "",
      incomeType: "irregular",
      horizonDays: 30,
      monthlyEssentials: 1_350_000,
      emergencyMonths: 3,
    },
    balances: { essentials: 0, emergency: 1_100_000, flexible: 0 },
    goals: [
      {
        id: "study",
        name: "",
        saved: 0,
        target: 2_000_000,
        deadline: "",
        priority: 1,
      },
    ],
  },
  receipt,
  30,
);
export function Landing() {
  const [registrationOpen, setRegistrationOpen] = useState(false);
  useEffect(() => {
    let active = true;
    api<{ registration: boolean }>("/availability")
      .then(({ registration }) => {
        if (active) setRegistrationOpen(registration);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const rows = [
    ["essentials", example.essentials],
    ["emergency", example.emergency],
    ["goal", example.goals[0].amount],
    ["flexible", example.flexible],
  ] as const;
  return (
    <PublicLayout>
      <section className="studio-landing-hero">
        <div className="studio-landing-copy">
          <h1>{t("studio.landingTitle")}</h1>
          <p>{t("studio.landingBody")}</p>
          <div className="studio-public-actions">
            <Link className="button primary" href="/demo">
              {t("demo.try")} <ArrowRight size={17} />
            </Link>
            {registrationOpen && (
              <Link className="button secondary" href="/register">
                {t("ui.create_account")} <ArrowRight size={17} />
              </Link>
            )}
            <Link className="button secondary" href="/login">
              {t("ui.sign_in")}
            </Link>
          </div>
        </div>
        <div className="studio-sample app-frame">
          <div className="studio-sample-top">
            <p>{t("studio.samplePlan")}</p>
            <Wallet size={23} aria-hidden="true" />
            <strong>{money(receipt)}</strong>
            <p>{t("studio.sampleReceipt")}</p>
          </div>
          <div className="studio-sample-content">
            <div className="ux-allocation-strip" aria-hidden="true">
              {rows.map(([key, value]) => (
                <span key={key} data-bucket={key} style={{ flexGrow: value }} />
              ))}
            </div>
            <dl className="ux-breakdown">
              {rows.map(([key, value]) => (
                <div key={key}>
                  <dt>
                    <span data-bucket={key} />
                    {t(`v2.${key}`)}
                  </dt>
                  <dd>{money(value)}</dd>
                </div>
              ))}
            </dl>
            <Link href="/demo" className="studio-text-link">
              {t("ui.explore_a_sample_plan")} <ArrowUpRight size={16} />
            </Link>
          </div>
        </div>
      </section>
      <section className="studio-landing-method">
        <div>
          <h2>{t("studio.methodTitle")}</h2>
          <p>{t("studio.methodBody")}</p>
          {registrationOpen && (
            <Link className="button primary" href="/register">
              {t("ui.create_account")} <ArrowRight size={17} />
            </Link>
          )}
        </div>
        <ul>
          <li>
            <CalendarDays size={22} />
            <span>{t("studio.methodBills")}</span>
          </li>
          <li>
            <Wallet size={22} />
            <span>{t("studio.methodPlan")}</span>
          </li>
          <li>
            <BookOpen size={22} />
            <span>{t("studio.methodLearn")}</span>
          </li>
        </ul>
      </section>
    </PublicLayout>
  );
}
