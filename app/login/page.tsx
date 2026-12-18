"use client"

import type React from "react"

import { useEffect, useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription } from "@/components/ui/alert"

export default function LoginPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { login } = useAuth()

  const registered = useMemo(() => searchParams.get("registered") === "1", [searchParams])
  const reset = useMemo(() => searchParams.get("reset") === "1", [searchParams])

  const [identifier, setIdentifier] = useState("")
  const [password, setPassword] = useState("")
  const [usePassword, setUsePassword] = useState(false)
  const [otp, setOtp] = useState("")
  const [codeFor, setCodeFor] = useState("") // identifier the WhatsApp code was sent for
  const [info, setInfo] = useState("")
  const [resendIn, setResendIn] = useState(0)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (resendIn <= 0) return
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [resendIn])

  const codeSent = !usePassword && codeFor !== "" && codeFor === identifier.trim()

  const sendCode = async () => {
    setError("")
    setInfo("")
    setLoading(true)
    const res = await fetch("/api/auth/login/otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ identifier: identifier.trim() }),
    })
    const json = await res.json().catch(() => ({}))
    setLoading(false)
    if (!res.ok || !json?.ok) {
      setError(json?.error || "Could not send the code")
      return
    }
    setCodeFor(identifier.trim())
    setOtp("")
    setResendIn(45)
    setInfo(`We sent a 6-digit login code to ${json.sentTo} on WhatsApp.`)
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")

    if (!usePassword && !codeSent) {
      await sendCode()
      return
    }
    if (!usePassword && !/^\d{6}$/.test(otp.trim())) {
      setError("Enter the 6-digit code sent to your WhatsApp")
      return
    }

    setLoading(true)
    const result = usePassword
      ? await login(identifier.trim(), password)
      : await login(identifier.trim(), "", otp.trim())
    if (result.ok) {
      router.push("/dashboard")
    } else {
      setError(result.error || "Login failed")
    }
    setLoading(false)
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-green-50 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold text-center">Login</CardTitle>
          <CardDescription className="text-center">Enter your mobile number and we&apos;ll send a login code on WhatsApp</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {registered && (
            <Alert className="bg-blue-50 border-blue-200">
              <AlertDescription className="text-blue-900">Account created. Please log in.</AlertDescription>
            </Alert>
          )}
          {reset && (
            <Alert className="bg-blue-50 border-blue-200">
              <AlertDescription className="text-blue-900">Password updated. Please log in.</AlertDescription>
            </Alert>
          )}
          {info && (
            <Alert className="bg-blue-50 border-blue-200">
              <AlertDescription className="text-blue-900">{info}</AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="identifier" className="text-base">
                Email or Mobile
              </Label>
              <Input
                id="identifier"
                placeholder="+91XXXXXXXXXX or you@example.com"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                onFocus={() => {
                  if (!identifier) setIdentifier("+91")
                }}
                required
                className="h-11"
              />
            </div>
            {usePassword ? (
              <div className="space-y-2">
                <Label htmlFor="password" className="text-base">
                  Password
                </Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="h-11"
                />
              </div>
            ) : (
              codeSent && (
                <div className="space-y-2">
                  <Label htmlFor="otp" className="text-base">
                    WhatsApp Code
                  </Label>
                  <Input
                    id="otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="6-digit code"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    autoFocus
                    className="h-11"
                  />
                  <button
                    type="button"
                    className="text-sm text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
                    disabled={loading || resendIn > 0}
                    onClick={sendCode}
                  >
                    {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
                  </button>
                </div>
              )
            )}
            <Button type="submit" className="w-full h-11 text-base" size="lg" disabled={loading}>
              {loading ? "Please wait..." : usePassword ? "Login" : codeSent ? "Verify & Login" : "Send Code on WhatsApp"}
            </Button>
          </form>

          <div className="text-sm text-center text-muted-foreground">
            <button
              type="button"
              className="text-primary hover:underline font-medium"
              onClick={() => {
                setUsePassword((v) => !v)
                setError("")
                setInfo("")
              }}
            >
              {usePassword ? "Login with WhatsApp code instead" : "Login with password instead"}
            </button>
            {usePassword && (
              <>
                {" · "}
                <Link href="/forgot-password" className="text-primary hover:underline font-medium">
                  Forgot password?
                </Link>
              </>
            )}
          </div>
        </CardContent>
        <CardFooter className="flex flex-col space-y-3 pt-6">
          <div className="text-base text-center text-muted-foreground">
            Don&apos;t have an account?{" "}
            <Link href="/signup" className="text-primary hover:underline font-semibold">
              Sign up
            </Link>
          </div>
          <div className="text-base text-center text-muted-foreground">
            <Link href="/" className="text-primary hover:underline font-semibold">
              Continue as guest
            </Link>
          </div>
        </CardFooter>
      </Card>
    </div>
  )
}
