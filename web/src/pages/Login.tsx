// ======================================================================
// Sign-in page.
//   - "Sign in with Google": real single sign-on. Google proves who you are and
//     gives the browser an ID token; our API checks it and matches your email to
//     a set-up user. (Okta and Azure AD work the same way: OpenID Connect.)
//   - Demo accounts: one click per role, for trying the app. Turned off in production.
// ======================================================================

import { useEffect, useRef, useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Divider } from '@astryxdesign/core/Divider'
import { getJSON, postJSON, type AuthConfig, type LoginResult, type User } from '../api'

// Google's sign-in library adds itself to the page as window.google
type GoogleId = {
  initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void
  renderButton: (element: HTMLElement, options: Record<string, unknown>) => void
}
declare global {
  interface Window { google?: { accounts: { id: GoogleId } } }
}

const ROLE_INFO: Record<User['role'], { label: string; variant: 'blue' | 'green' | 'purple'; can: string }> = {
  crew: { label: 'Crew', variant: 'green', can: 'Counts stock and receives invoices at their store' },
  manager: { label: 'Manager', variant: 'blue', can: 'Everything crew can do, plus the shelf order' },
  market_manager: { label: 'Market manager', variant: 'blue', can: 'Every store in their market' },
  region_ops: { label: 'Region ops', variant: 'purple', can: 'Every market in their region' },
  admin: { label: 'Corporate admin', variant: 'purple', can: 'Every store, every region' },
}

export function Login({ onSignedIn }: { onSignedIn: (result: LoginResult) => void }) {
  const [config, setConfig] = useState<AuthConfig>()
  const [demoUsers, setDemoUsers] = useState<User[]>([])
  const [error, setError] = useState<string>()
  const googleButton = useRef<HTMLDivElement>(null)

  useEffect(() => {
    getJSON<AuthConfig>('/auth/config')
      .then((c) => {
        setConfig(c)
        if (c.demo_logins) getJSON<User[]>('/auth/demo-users').then(setDemoUsers)
      })
      .catch(() => setError('Cannot reach the API. Is it running on port 8000?'))
  }, [])

  // Load Google's sign-in button when the API says Google sign-in is set up
  useEffect(() => {
    const clientId = config?.google_client_id
    if (!clientId) return
    const draw = () => {
      if (!window.google || !googleButton.current) return
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: ({ credential }) =>
          postJSON<LoginResult>('/auth/google', { credential }).then(onSignedIn).catch((e) => setError(e.message)),
      })
      window.google.accounts.id.renderButton(googleButton.current, { theme: 'outline', size: 'large', text: 'signin_with', width: 320 })
    }
    if (window.google) return draw()
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = draw
    document.head.appendChild(script)
  }, [config, onSignedIn])

  const demoLogin = (email: string) =>
    postJSON<LoginResult>('/auth/dev-login', { email }).then(onSignedIn).catch((e) => setError(e.message))

  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <Card padding={8} style={{ width: 'min(560px, 100%)' }}>
        <VStack gap={5}>
          <VStack gap={1}>
            <Heading level={1}>📦 ShelfSignal</Heading>
            <Text type="large" color="secondary">Sign in to count stock and check invoices.</Text>
          </VStack>

          {error && <Banner status="error" title={error} />}

          {/* Company single sign-on */}
          <VStack gap={2}>
            <Text weight="semibold">Company sign-in</Text>
            {config?.google_client_id ? (
              <div ref={googleButton} />
            ) : (
              <Text color="secondary">Google sign-in is not set up yet. Add GOOGLE_CLIENT_ID to the API's .env file to turn it on.</Text>
            )}
          </VStack>

          {config?.demo_logins && demoUsers.length > 0 && (
            <>
              <Divider />
              <VStack gap={2}>
                <Text weight="semibold">Or try a demo account</Text>
                {demoUsers.map((u) => (
                  <Card key={u.id} padding={3}>
                    <HStack gap={3} vAlign="center">
                      <VStack gap={0.5} style={{ flex: 1 }}>
                        <HStack gap={2} vAlign="center">
                          <Text weight="semibold">{u.name}</Text>
                          <Badge label={ROLE_INFO[u.role].label} variant={ROLE_INFO[u.role].variant} />
                        </HStack>
                        <Text type="supporting" color="secondary">
                          {u.scope} · {ROLE_INFO[u.role].can}
                        </Text>
                      </VStack>
                      <Button label="Sign in" onClick={() => demoLogin(u.email)} />
                    </HStack>
                  </Card>
                ))}
              </VStack>
            </>
          )}
        </VStack>
      </Card>
    </div>
  )
}
