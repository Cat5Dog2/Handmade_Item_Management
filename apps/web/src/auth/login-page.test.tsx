import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_MESSAGES } from "../messages/display-messages";
import { LoginRecordError } from "./auth-provider";
import { LoginRoute } from "./login-page";

const authHooks = vi.hoisted(() => ({
  clearAuthNotice: vi.fn(),
  getIdToken: vi.fn(),
  guestLogin: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  setAuthNotice: vi.fn(),
  setIdTokenProvider: vi.fn(),
  useAppAuth: vi.fn(),
  useAuthSession: vi.fn()
}));

vi.mock("./auth-provider", async () => {
  const actual = await vi.importActual<typeof import("./auth-provider")>(
    "./auth-provider"
  );

  return {
    ...actual,
    useAppAuth: authHooks.useAppAuth
  };
});

vi.mock("./auth-session", async () => {
  const actual = await vi.importActual<typeof import("./auth-session")>(
    "./auth-session"
  );

  return {
    ...actual,
    useAuthSession: authHooks.useAuthSession
  };
});

function renderLoginRoute() {
  return render(
    <MemoryRouter
      future={{
        v7_relativeSplatPath: true,
        v7_startTransition: true
      }}
      initialEntries={["/login"]}
    >
      <LoginRoute />
    </MemoryRouter>
  );
}

function setDefaultHooks({
  isAuthReady = true,
  isAuthenticated = false,
  isLoginInProgress = false
}: {
  isAuthReady?: boolean;
  isAuthenticated?: boolean;
  isLoginInProgress?: boolean;
} = {}) {
  authHooks.useAppAuth.mockReturnValue({
    authUser: null,
    guestLogin: authHooks.guestLogin,
    isAuthenticated,
    isAuthReady,
    isLoginInProgress,
    login: authHooks.login,
    logout: authHooks.logout,
    sendPasswordResetEmail: authHooks.sendPasswordResetEmail
  });

  authHooks.useAuthSession.mockReturnValue({
    authNotice: null,
    clearAuthNotice: authHooks.clearAuthNotice,
    getIdToken: authHooks.getIdToken,
    setAuthNotice: authHooks.setAuthNotice,
    setIdTokenProvider: authHooks.setIdTokenProvider
  });
}

describe("LoginRoute", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_ENABLE_GUEST_LOGIN", "false");
    authHooks.clearAuthNotice.mockReset();
    authHooks.getIdToken.mockReset();
    authHooks.guestLogin.mockReset();
    authHooks.login.mockReset();
    authHooks.logout.mockReset();
    authHooks.sendPasswordResetEmail.mockReset();
    authHooks.setAuthNotice.mockReset();
    authHooks.setIdTokenProvider.mockReset();
    authHooks.useAppAuth.mockReset();
    authHooks.useAuthSession.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("shows the auth status page while auth is not ready", () => {
    setDefaultHooks({
      isAuthReady: false
    });

    renderLoginRoute();

    expect(
      screen.getByRole("heading", { name: "確認中" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "ログイン" })
    ).not.toBeInTheDocument();
  });

  it("shows validation errors when the login form is submitted empty", async () => {
    setDefaultHooks();

    renderLoginRoute();

    const form = document.querySelector("form");
    expect(form).not.toBeNull();

    if (!form) {
      throw new Error("Login form was not rendered.");
    }

    fireEvent.submit(form);

    expect(
      await screen.findByText("メールアドレスを入力してください。")
    ).toBeInTheDocument();
    expect(screen.getByText("パスワードを入力してください。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ログイン" })).toBeDisabled();
  });

  it.each([undefined, "", "false"])(
    "shows only the regular login when VITE_ENABLE_GUEST_LOGIN is %j",
    (flagValue) => {
      vi.stubEnv("VITE_ENABLE_GUEST_LOGIN", flagValue);
      setDefaultHooks();

      renderLoginRoute();

      expect(
        screen.getByRole("button", { name: "ログイン" })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /ゲスト/ })
      ).not.toBeInTheDocument();
    }
  );

  it("reads the guest login flag the same way as the API", () => {
    vi.stubEnv("VITE_ENABLE_GUEST_LOGIN", " TRUE ");
    setDefaultHooks();

    renderLoginRoute();

    expect(
      screen.getByRole("button", { name: "ゲストとして試す" })
    ).toBeInTheDocument();
  });

  it("starts guest login when the demo feature flag is enabled", async () => {
    vi.stubEnv("VITE_ENABLE_GUEST_LOGIN", "true");
    authHooks.guestLogin.mockResolvedValue(undefined);
    setDefaultHooks();

    renderLoginRoute();

    fireEvent.click(screen.getByRole("button", { name: "ゲストとして試す" }));

    await waitFor(() => {
      expect(authHooks.guestLogin).toHaveBeenCalledTimes(1);
    });
    expect(authHooks.clearAuthNotice).toHaveBeenCalledTimes(1);
  });

  it("shows a retryable message when guest authentication fails", async () => {
    vi.stubEnv("VITE_ENABLE_GUEST_LOGIN", "true");
    authHooks.guestLogin.mockRejectedValue(new Error("anonymous auth failed"));
    setDefaultHooks();

    renderLoginRoute();

    fireEvent.click(screen.getByRole("button", { name: "ゲストとして試す" }));

    expect(
      await screen.findByText(AUTH_MESSAGES.guestLoginFailed)
    ).toBeInTheDocument();
  });

  it("shows the login record failure message when login record submission fails", async () => {
    authHooks.login.mockRejectedValue(new LoginRecordError());
    setDefaultHooks();

    renderLoginRoute();

    fireEvent.input(screen.getByLabelText("メールアドレス"), {
      target: { value: "owner@example.com" }
    });
    fireEvent.blur(screen.getByLabelText("メールアドレス"));
    fireEvent.input(screen.getByLabelText("パスワード"), {
      target: { value: "password123" }
    });
    fireEvent.blur(screen.getByLabelText("パスワード"));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "ログイン" })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));

    await waitFor(() => {
      expect(authHooks.login).toHaveBeenCalledWith({
        email: "owner@example.com",
        password: "password123"
      });
    });

    expect(authHooks.login).toHaveBeenCalledWith({
      email: "owner@example.com",
      password: "password123"
    });
    expect(authHooks.clearAuthNotice).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(AUTH_MESSAGES.loginRecordFailed)
    ).toBeInTheDocument();
  });
});
