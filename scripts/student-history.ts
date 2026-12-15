import assert from "node:assert/strict";

export const STUDENT_CUTOFF = "2026-12-01";
export const ALLOWANCE = 3_000_000;
const recentSpending = [
  2_480_000, 2_610_000, 2_390_000, 3_180_000, 2_960_000, 2_520_000,
];
type Category =
  | "food"
  | "transport"
  | "utilities"
  | "other"
  | "entertainment"
  | "shopping"
  | "education";
type Expense = {
  day: number;
  time: number;
  note: string;
  amount: number;
  category: Category;
  envelope: "essentials" | "flexible";
  internet?: boolean;
};

export function studentHistory() {
  return Array.from({ length: 60 }, (_, index) => {
    const first = new Date(Date.UTC(2026, 11 - 60 + index, 1));
    const month = first.toISOString().slice(0, 7);
    const lastDay = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
    ).getUTCDate();
    let rng = (index + 73) * 269;
    const pick = (a: number, b: number) => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return a + (rng % (b - a + 1));
    };
    const expenses: Expense[] = [];
    const add = (
      day: number,
      time: number,
      note: string,
      amount: number,
      category: Category,
      envelope: Expense["envelope"] = "essentials",
      internet = false,
    ) =>
      expenses.push({ day, time, note, amount, category, envelope, internet });
    const weekdays: number[] = [],
      weekends: number[] = [];
    for (let day = 1; day <= lastDay; day++) {
      const weekday = (first.getUTCDay() + day - 1) % 7;
      (weekday === 0 || weekday === 6 ? weekends : weekdays).push(day);
    }
    const campusCount = 8 + (index % 3);
    const campusDays = new Set(
      Array.from(
        { length: campusCount },
        (_, i) =>
          weekdays[
            (Math.floor((i * weekdays.length) / campusCount) + index) %
              weekdays.length
          ],
      ),
    );
    const outing = weekends[(index + 2) % weekends.length];
    const lunch = [
      "Nasi ayam di kantin fakultas",
      "Makan siang di warteg",
      "Bakso dekat kampus",
      "Nasi padang habis kelas",
      "Soto dan es teh",
    ];
    const dinner = [
      "Nasi goreng dekat kos",
      "Makan malam di warung",
      "Pecel lele dan nasi",
      "Ayam geprek untuk makan malam",
      "Mie ayam malam",
    ];
    for (let day = 1; day <= lastDay; day++) {
      if (day === outing || (day + index) % 5 < 2) {
        add(
          day,
          12,
          lunch[pick(0, lunch.length - 1)],
          pick(16, 29) * 1000,
          "food",
        );
        add(
          day,
          18,
          dinner[pick(0, dinner.length - 1)],
          pick(15, 28) * 1000,
          "food",
        );
      } else if (weekends.includes(day)) {
        add(
          day,
          12,
          "Dua porsi makan di warung dekat kos",
          pick(20, 27) * 1000,
          "food",
        );
      } else {
        add(
          day,
          12,
          "Paket makan siang dan malam",
          pick(30, 46) * 1000,
          "food",
        );
      }
      if (campusDays.has(day)) {
        add(
          day,
          7,
          "Gojek berangkat ke kampus",
          pick(12, 15) * 1000,
          "transport",
        );
        add(day, 19, "Gojek pulang ke kos", pick(12, 15) * 1000, "transport");
      }
    }
    for (let day = pick(1, 6); day <= lastDay; day += pick(6, 8))
      add(day, 17, "Laundry kiloan dekat kos", pick(24, 39) * 1000, "other");
    add(
      6,
      10,
      "Paket internet mahasiswa",
      100_000,
      "utilities",
      "essentials",
      true,
    );
    [
      "Gojek ke mal",
      "Gojek dari mal ke kafe",
      "Gojek pulang setelah jalan",
      "Gojek ke toko buku",
    ]
      .slice(0, 3 + (index % 2))
      .forEach((note, i) =>
        add(
          outing,
          10 + i * 3,
          note,
          pick(12, 15) * 1000,
          "transport",
          "flexible",
        ),
      );
    const target =
      recentSpending[index - 54] ?? 2_240_000 + pick(0, 69) * 10_000;
    // These larger purchases account for the remainder after daily, individually priced records.
    const extras = [
      [5, "Belanja beras, telur, dan stok dapur kos", "food", "essentials", 21],
      [11, "Isi saldo KRL dan bus untuk kuliah", "transport", "essentials", 13],
      [
        17,
        "Kebutuhan kos, sabun, dan alat tulis",
        "shopping",
        "essentials",
        17,
      ],
      [
        outing,
        "Makan dan aktivitas di mal dengan teman",
        "entertainment",
        "flexible",
        23,
      ],
      [22, "Kopi dan camilan kerja kelompok", "entertainment", "flexible", 10],
      [
        26,
        index === 57
          ? "Tiket acara kampus dan makan bersama"
          : "Belanja bulanan dan keperluan kelas",
        "shopping",
        "flexible",
        16,
      ],
    ] as const;
    // On some days the two meals are paid together, leaving room for individual ride charges.
    for (
      let day = 2;
      expenses.length + extras.length + 1 > 78 && day < lastDay;
      day++
    ) {
      if (day === outing) continue;
      const firstMeal = expenses.find(
        (e) => e.day === day && e.time === 12 && e.category === "food",
      );
      const evening = expenses.findIndex(
        (e) => e.day === day && e.time === 18 && e.category === "food",
      );
      if (firstMeal && evening >= 0) {
        firstMeal.amount += expenses[evening].amount;
        firstMeal.note = "Bayar sekaligus untuk makan siang dan malam";
        expenses.splice(evening, 1);
      }
    }
    const budget = target - expenses.reduce((s, e) => s + e.amount, 0);
    let remaining = budget;
    extras.forEach(([day, note, category, envelope, weight], i) => {
      const amount =
        i === extras.length - 1
          ? remaining
          : Math.round((budget * weight) / 100 / 1000) * 1000;
      assert.ok(
        amount > 0,
        `${month} has insufficient room for its shopping entries`,
      );
      add(day, 16, note, amount, category, envelope);
      remaining -= amount;
    });
    expenses.sort((a, b) => a.day - b.day || a.time - b.time);
    assert.ok(
      expenses.length + 1 >= 60 && expenses.length + 1 <= 78,
      `${month}: ${expenses.length + 1} entries`,
    );
    assert.equal(
      expenses.reduce((s, e) => s + e.amount, 0),
      target,
    );
    return { month, expenses, target };
  });
}
