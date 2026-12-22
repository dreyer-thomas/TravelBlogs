// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import RegisterForm from "../../../src/components/account/register-form";
import { LocaleProvider } from "../../../src/utils/locale-context";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("RegisterForm (Story 19.5)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const renderForm = (locale: "en" | "de" = "en") =>
    render(
      <LocaleProvider initialLocale={locale}>
        <RegisterForm token="tok-1" tripTitle="Norway <b>" />
      </LocaleProvider>,
    );

  const submit = (name: string, email: string, label = "Create account") => {
    fireEvent.change(screen.getByLabelText("Name" ), { target: { value: name } });
    fireEvent.change(screen.getByLabelText(/^E-?[Mm]ail$/), { target: { value: email } });
    fireEvent.click(screen.getByRole("button", { name: label }));
  };

  it("names the trip and links to sign-in with the share page as target", () => {
    renderForm();
    expect(screen.getByRole("heading", { name: "Create an account" })).toBeInTheDocument();
    expect(screen.getByText('to read and comment on "Norway <b>"')).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/sign-in?callbackUrl=${encodeURIComponent("/trips/share/tok-1")}`,
    );
  });

  it("posts name, email and the UI locale, then shows 'Check your email'", async () => {
    fetchMock.mockResolvedValue(json(200, { data: { accepted: true }, error: null }));
    renderForm("de");
    submit(" Nora ", "nora@example.com", "Konto anlegen");

    expect(await screen.findByRole("heading", { name: "Schau in dein E-Mail-Postfach" })).toBeInTheDocument();
    expect(screen.getByText(/nora@example\.com/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/trips/share/tok-1/registrations",
      expect.objectContaining({ method: "POST" }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      name: "Nora",
      email: "nora@example.com",
      language: "de",
    });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("validates name and email before posting", async () => {
    renderForm();
    submit("", "nora@example.com");
    expect(await screen.findByText("Please enter your name.")).toBeInTheDocument();
    submit("Nora", "not-an-address");
    expect(await screen.findByText("Enter your name and a valid email address.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows translated errors for 400, 404 and anything else", async () => {
    renderForm();
    fetchMock.mockResolvedValueOnce(json(400, { data: null, error: { code: "VALIDATION_ERROR", message: "x" } }));
    submit("Nora", "nora@example.com");
    expect(await screen.findByText("Enter your name and a valid email address.")).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce(json(404, { data: null, error: { code: "NOT_FOUND", message: "x" } }));
    submit("Nora", "nora@example.com");
    expect(await screen.findByText("This share link is no longer valid.")).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce(json(500, { data: null, error: { code: "X", message: "x" } }));
    submit("Nora", "nora@example.com");
    expect(await screen.findByText("Your registration could not be sent. Please try again.")).toBeInTheDocument();
  });
});
