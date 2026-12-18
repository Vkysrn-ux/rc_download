"use client"

import type React from "react"

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription } from "@/components/ui/alert"

export default function SignupPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { signup } = useAuth()

  const [refCode, setRefCode] = useState("")
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("+91")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [error, setError] = useState("")
  const [info, setInfo] = useState("")
  const [loading, setLoading] = useState(false)
  const [otp, setOtp] = useState("")
  const [otpPhone, setOtpPhone] = useState("") // the number the code was sent to
  const [resendIn, setResendIn] = useState(0)

  useEffect(() => {
    if (resendIn <= 0) return
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [resendIn])

  const sendCode = async () => {
    setError("")
    setInfo("")
    setLoading(true)
    const res = await fetch("/api/auth/signup/otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: phone.trim(), email: email.trim() || undefined }),
    })
    const json = await res.json().catch(() => ({}))
    setLoading(false)
    if (!res.ok || !json?.ok) {
      setError(json?.error || "Could not send the code")
      return false
    }
    setOtpPhone(phone.trim())
    setOtp("")
    setResendIn(45)
    setInfo(`We sent a 6-digit code to ${json.phone} on WhatsApp. Enter it below to finish signing up.`)
    return true
  }

  useEffect(() => {
    const ref = searchParams.get("ref")
    if (ref) setRefCode(ref.toUpperCase())
  }, [searchParams])

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setInfo("")

    const trimmedName = name.trim()
    const trimmedEmail = email.trim()
    const trimmedPhone = phone.trim()

    if (!trimmedName) {
      setError("Full name is required")
      return
    }

    const phoneDigits = trimmedPhone.replace(/\D/g, "")
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      setError("Please enter a valid 10-digit mobile number")
      return
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match")
      return
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters")
      return
    }

    // Step 1: send the WhatsApp code (again if the number was changed)
    if (!otpPhone || otpPhone !== trimmedPhone) {
      await sendCode()
      return
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      setError("Enter the 6-digit code sent to your WhatsApp")
      return
    }

    // Step 2: create the account with the code
    setLoading(true)
    const result = await signup(trimmedName, trimmedEmail, trimmedPhone, password, refCode || undefined, otp.trim())
    if (!result.ok) {
      setError(result.error || "Signup failed")
      setLoading(false)
      return
    }

    setInfo("Account created. Redirecting to login…")
    setLoading(false)
    setTimeout(() => router.push("/login?registered=1"), 700)
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-green-50 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold text-center">Create Account</CardTitle>
          <CardDescription className="text-center">Sign up to get discounted RC document downloads</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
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

          <form onSubmit={handleSignup} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Full Name</Label>
              <Input
                id="name"
                type="text"
                placeholder="John Doe"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">WhatsApp Mobile Number</Label>
              <Input
                id="phone"
                inputMode="tel"
                placeholder="+91XXXXXXXXXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmPassword">Confirm Password</Label>
              <Input
                id="confirmPassword"
                type="password"
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="refCode">Referral Code (optional)</Label>
              <Input
                id="refCode"
                type="text"
                placeholder="e.g. RCAB12CD"
                value={refCode}
                onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                autoComplete="off"
              />
            </div>
            {otpPhone && otpPhone === phone.trim() && (
              <div className="space-y-2">
                <Label htmlFor="otp">WhatsApp Code</Label>
                <Input
                  id="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  autoFocus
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
            )}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading
                ? "Please wait..."
                : otpPhone && otpPhone === phone.trim()
                  ? "Verify & Create Account"
                  : "Send Code on WhatsApp"}
            </Button>
            <p className="text-xs text-center text-muted-foreground">
              We confirm your mobile number on WhatsApp. You get the ₹30 bonus once it is verified.
            </p>
          </form>
        </CardContent>
        <CardFooter className="flex flex-col space-y-2">
          <div className="text-sm text-center text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="text-primary hover:underline font-medium">
              Login
            </Link>
          </div>
          <div className="text-sm text-center text-muted-foreground">
            <Link href="/" className="text-primary hover:underline font-medium">
              Continue as guest
            </Link>
          </div>
        </CardFooter>
      </Card>
    </div>
  )
}
