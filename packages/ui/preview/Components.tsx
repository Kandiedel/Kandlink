import { useState } from 'react';

import {
  AliasField,
  Badge,
  badgeStatuses,
  Button,
  buttonVariants,
  EmptyState,
  TextAreaField,
  TextField,
  Ticket,
  TicketTear,
} from '../src/index.ts';
import styles from './preview.module.css';

import type { AvailabilityState } from '../src/index.ts';

const availabilityMessages: Record<AvailabilityState, string> = {
  checking: 'Checking availability…',
  available: 'Available.',
  unavailable: 'Already taken. Try another code.',
};

function Buttons() {
  const [busy, setBusy] = useState(false);
  return (
    <div className={styles.stack}>
      <div className={styles.buttons}>
        {buttonVariants.map((variant) => (
          <Button key={variant} type="button" variant={variant}>
            {variant}
          </Button>
        ))}
      </div>
      <div className={styles.buttons}>
        {buttonVariants.map((variant) => (
          <Button key={variant} type="button" variant={variant} disabled>
            {variant} disabled
          </Button>
        ))}
      </div>
      <div className={styles.buttons}>
        <Button
          type="button"
          busy={busy}
          busyLabel="Saving"
          onClick={() => {
            setBusy(true);
            window.setTimeout(() => {
              setBusy(false);
            }, 2000);
          }}
        >
          Save (busy for 2 s)
        </Button>
        <Button type="button" variant="secondary" busy busyLabel="Loading">
          Always busy
        </Button>
      </div>
    </div>
  );
}

function Fields() {
  const [availability, setAvailability] = useState<AvailabilityState | undefined>(undefined);
  return (
    <form
      className={styles.fields}
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <TextField
        label="Email"
        type="email"
        name="email"
        inputMode="email"
        autoComplete="email"
        hint="We send the sign-in link here."
      />
      <TextField
        label="Password"
        type="password"
        name="password"
        autoComplete="current-password"
        error="The password must have at least 12 characters."
        defaultValue="short"
      />
      <TextField
        label="Target URL"
        type="url"
        name="url"
        inputMode="url"
        autoComplete="off"
        disabled
        defaultValue="https://example.org/a/long/path"
      />
      <TextAreaField
        label="Details (optional)"
        name="description"
        maxLength={1000}
        hint="At most 1,000 characters."
      />
      <AliasField
        label="Short code (optional)"
        name="code"
        prefix={`${__SHORT_HOST__}/`}
        hint="Letters, numbers and hyphens."
        {...(availability === undefined
          ? {}
          : { availability: { state: availability, message: availabilityMessages[availability] } })}
      />
      <fieldset className={styles.switch}>
        <legend className="visually-hidden">Availability state</legend>
        {(['none', 'checking', 'available', 'unavailable'] as const).map((state) => (
          <label key={state} className={styles.switchOption}>
            <input
              type="radio"
              name="availability"
              checked={(availability ?? 'none') === state}
              onChange={() => {
                setAvailability(state === 'none' ? undefined : state);
              }}
            />
            {state}
          </label>
        ))}
      </fieldset>
    </form>
  );
}

export function Components() {
  return (
    <>
      <section className={styles.section} aria-labelledby="buttons">
        <h2 id="buttons">Buttons</h2>
        <Buttons />
      </section>

      <section className={styles.section} aria-labelledby="fields">
        <h2 id="fields">Fields</h2>
        <Fields />
      </section>

      <section className={styles.section} aria-labelledby="badges">
        <h2 id="badges">Badges</h2>
        <div className={styles.buttons}>
          {badgeStatuses.map((status) => (
            <Badge key={status} status={status}>
              {status}
            </Badge>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="tickets">
        <h2 id="tickets">Tickets</h2>
        <div className={styles.ticketGrid}>
          <Ticket as="aside" aria-label="Selected link">
            <code className={styles.ticketLabel}>SELECTED</code>
            <code className={styles.ticketCode}>k7xQp2m</code>
            <code className={styles.ticketTarget}>
              → example.org/blog/2026/12/how-we-rebuilt-our-onboarding-flow
            </code>
            <TicketTear />
            <div className={styles.buttons}>
              <Badge status="active">active</Badge>
              <Badge status="alias">alias</Badge>
            </div>
            <div className={styles.buttons}>
              <Button type="button">Copy</Button>
              <Button type="button" variant="secondary">
                Edit
              </Button>
              <Button type="button" variant="destructive">
                Delete
              </Button>
            </div>
          </Ticket>
          <Ticket size="sm">
            <code className={styles.ticketCode}>k7xQp2m</code>
            <TicketTear />
            <code className={styles.ticketLabel}>4 812 clicks</code>
          </Ticket>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="empty">
        <h2 id="empty">Empty state</h2>
        <EmptyState
          title="No links yet"
          headingLevel={3}
          action={<Button type="button">Create a link</Button>}
        >
          Paste a long URL to create your first short link.
        </EmptyState>
        <EmptyState>Nothing matches this search.</EmptyState>
      </section>
    </>
  );
}
