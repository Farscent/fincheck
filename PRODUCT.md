# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React/TypeScript, Vite, Express and SQLite on Node 22. See [the handover](docs/HANDOVER.md) and [current acceptance criteria](docs/PRODUCT_SPEC.md).

## Users

Everyday Indonesians, including people with irregular income, essential obligations, limited financial literacy, and unexpected expenses. Prioritization between salaried and irregular-income users remains open; both workflows are supported.

## Product Purpose

Help a person decide how to allocate money whenever income arrives. Cover essentials, build emergency preparedness, fund goals, and explain decisions with practical financial education.

## Positioning

Adaptive income-event planning informed by actual obligations and existing reserves; deterministic calculations with Ask FinCheck explanations.

## Operating Context

Manual entry of income and spending, IDR, mobile and desktop PWA, no bank connectivity. Users may have uncertain next-pay dates and limited surplus.

## Capabilities and Constraints

Authentication, persistent isolated records, integer rupiah, one transaction flow, adjustable allocations, goal management, contextual education, settings, export, Ask FinCheck and an offline public shell. Start empty unless the user enters opening funds. See the [QA guide](docs/QA.md) for verification and retrieval limits.

## Evidence on Hand

Research context and verification status are in the [source registry](docs/FINANCIAL_KNOWLEDGE_SOURCES.md). Product impact and partnerships have not been established.

## Product Principles

Recommend essentials before savings. Keep the user in control and expose trade-offs at the moment they matter. Teach by doing, keep month views simple and show the result of each successful action immediately. AI explains rather than computing authoritative amounts or moving money.

## Accessibility & Inclusion

Complete Indonesian and English UI, with Indonesian as the default; currency remains IDR. Keyboard-accessible ID | EN controls preserve the active page and form inputs. Readable amounts, properly named controls with separate descriptions, responsive layouts, and reduced motion. User tests remain necessary.

## Brand Commitments

FinCheck (Financial Check). “Kelola keuanganmu. Siapkan masa depanmu.” / “Check your finances. Build your future.” Retain the existing restrained green/neutral visual system, self-hosted typography, and a simple wallet/checkmark vector mark.
