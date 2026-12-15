import { useState } from "react";
import { useLocale, setLocale, t } from "../i18n";
import { api } from "../api";
import type { Locale } from "../../shared/locale";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, Globe2 } from "lucide-react";
import { Button } from "./ui/primitives";

const languages = [
  { locale: "id-ID", code: "ID", name: "Bahasa Indonesia" },
  { locale: "en-US", code: "EN", name: "English" },
] as const;
export function LanguageSwitcher({
  authenticated = false,
}: {
  authenticated?: boolean;
}) {
  const locale = useLocale();
  const current =
    languages.find((language) => language.locale === locale) ?? languages[0];
  const [error, setError] = useState(false);
  async function choose(value: Locale) {
    setLocale(value);
    setError(false);
    if (authenticated) {
      try {
        await api("/preferences", { locale: value });
      } catch {
        setError(true);
      }
    }
  }
  return (
    <div className="language-control">
      <Menu.Root modal={false}>
        <Menu.Trigger asChild>
          <Button
            variant="outline"
            type="button"
            className="finance-language-trigger"
            aria-label={`${t("language.choose")}: ${current.code}`}
          >
            <Globe2 size={17} aria-hidden="true" />
            <span>{current.code}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </Button>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            align="end"
            sideOffset={8}
            collisionPadding={12}
            className="finance-language-menu"
          >
            <Menu.Label className="finance-language-heading">
              <span>{t("fin.languageCurrent")}</span>
              <strong lang={current.locale}>{current.name}</strong>
            </Menu.Label>
            <Menu.RadioGroup
              value={locale}
              onValueChange={(value) => {
                const choice = languages.find(
                  (language) => language.locale === value,
                );
                if (choice && choice.locale !== locale)
                  void choose(choice.locale);
              }}
            >
              {languages.map((language) => (
                <Menu.RadioItem
                  key={language.locale}
                  value={language.locale}
                  lang={language.locale}
                  className="finance-language-option"
                >
                  <span>{language.name}</span>
                  <Menu.ItemIndicator>
                    <Check size={16} aria-hidden="true" />
                  </Menu.ItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      {error && <small role="status">{t("language.localOnly")}</small>}
    </div>
  );
}
