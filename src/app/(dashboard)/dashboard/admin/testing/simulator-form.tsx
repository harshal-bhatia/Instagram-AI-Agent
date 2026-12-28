"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { FormMessage } from "@/components/drafts/pending-draft-form";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { simulateIncomingMessage } from "./actions";

const SAMPLES = [
  { label: "Price", text: "Hi! What's the price of the blue mug?" },
  { label: "Delivery", text: "Do you deliver to Pune? How long does it take?" },
  {
    label: "Hinglish",
    text: "bhaiya ye available hai kya? cod milega?",
  },
  {
    label: "Complaint",
    text: "My order arrived broken. I want a refund right now.",
  },
  {
    label: "Not in the knowledge base",
    text: "Can you print my company logo on 200 pieces by Friday?",
  },
  {
    label: "Spam",
    text: "Earn $5000 a week from home!!! Click the link in my bio",
  },
];

const CHANNELS = [
  { value: "dm", label: "Direct message" },
  { value: "comment", label: "Comment on a reel" },
  { value: "owner_dm", label: "Your own reply, typed in Instagram" },
];

export function SimulatorForm() {
  const [state, formAction, pending] = useActionState(
    simulateIncomingMessage,
    {},
  );
  const [text, setText] = useState(SAMPLES[0]!.text);
  const [channel, setChannel] = useState("dm");
  const fromShop = channel === "owner_dm";

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <legend className="mb-2 font-medium">Where it arrives</legend>
        {CHANNELS.map((option) => (
          <label key={option.value} className="flex items-center gap-2">
            <input
              type="radio"
              name="channel"
              value={option.value}
              checked={channel === option.value}
              onChange={() => setChannel(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      {channel === "comment" && (
        <Field
          label="What the reel shows (its caption)"
          htmlFor="simulate-caption"
          hint="Optional. On a real account the caption is read from Instagram."
        >
          <Input
            id="simulate-caption"
            name="caption"
            maxLength={2200}
            placeholder="Our new blue mug, handmade in Jaipur"
          />
        </Field>
      )}
      <Field
        label={fromShop ? "What you write" : "What the customer writes"}
        htmlFor="simulate-text"
        hint={
          fromShop
            ? "As if you answered the test customer's DM yourself, in the Instagram app."
            : undefined
        }
      >
        <Textarea
          id="simulate-text"
          name="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          rows={2}
          required
        />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Try:</span>
        {SAMPLES.map((sample) => (
          <Button
            key={sample.label}
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => setText(sample.text)}
          >
            {sample.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send test message"}
        </Button>
        <FormMessage state={state} />
        {state.ok && !fromShop && (
          <Link
            href="/dashboard/inbox"
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Open the Inbox
          </Link>
        )}
      </div>
    </form>
  );
}
