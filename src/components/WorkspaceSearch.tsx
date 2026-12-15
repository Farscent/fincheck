import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, ArrowUpRight, Search, X } from "lucide-react";
import { Button, Input } from "./ui/primitives";
import { Link } from "../routes";
import { getLocale, t } from "../i18n";

export type PageGroup = {
  id: string;
  title: string;
  description: string;
  items: { label: string; href: string; description: string }[];
};

export function WorkspaceSearch({ items }: { items: PageGroup[] }) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [group, setGroup] = useState(items[0].id);
  const activeGroup = items.find((item) => item.id === group) ?? items[0];
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        setQuery("");
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const needle = query.trim().toLocaleLowerCase(getLocale());
  const matches = needle
    ? items.flatMap((section) =>
        section.items.filter((item) =>
          `${item.label} ${item.href} ${item.description} ${section.title}`
            .toLocaleLowerCase(getLocale())
            .includes(needle),
        ),
      )
    : activeGroup.items;
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) setQuery("");
      }}
    >
      <Dialog.Trigger asChild>
        <Button
          variant="outline"
          type="button"
          className="finance-search-trigger"
          aria-label={t("fin.findPage")}
        >
          <Search size={16} />
          <span>{t("fin.findPage")}</span>
          <kbd>Ctrl K</kbd>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="finance-command-overlay" />
        <Dialog.Content
          className="finance-command"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            input.current?.focus();
          }}
        >
          <div className="finance-command-head">
            <Dialog.Title>{t("fin.findPage")}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t("ux.close")}>
                <X size={16} />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="ux-sr-only">
            {t("fin.findPageHelp")}
          </Dialog.Description>
          <div className="finance-command-input">
            <Search size={17} aria-hidden="true" />
            <Input
              ref={input}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("fin.searchPlaceholder")}
              aria-label={t("fin.findPage")}
            />
          </div>
          <div className="finance-command-layout">
            <div
              className="finance-command-categories"
              role="group"
              aria-label={t("fin.pageGroups")}
            >
              {items.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  aria-pressed={group === section.id && !needle}
                  onClick={() => {
                    setGroup(section.id);
                    setQuery("");
                  }}
                >
                  {section.title}
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="finance-command-results">
              <div className="finance-command-section">
                <h3>{needle ? t("fin.searchResults") : activeGroup.title}</h3>
                {!needle && <p>{activeGroup.description}</p>}
              </div>
              {matches.length ? (
                <ul>
                  {matches.map((item) => (
                    <li key={item.href}>
                      <Dialog.Close asChild>
                        <Link href={item.href}>
                          <span>
                            <strong>{item.label}</strong>
                            <small>{item.description}</small>
                          </span>
                          <ArrowUpRight size={16} aria-hidden="true" />
                        </Link>
                      </Dialog.Close>
                    </li>
                  ))}
                </ul>
              ) : (
                <p role="status">{t("fin.noPages")}</p>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
