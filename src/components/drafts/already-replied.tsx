import { Notice } from "@/components/ui/notice";

export function AlreadyRepliedNotice() {
  return (
    <Notice tone="warning">
      <span className="font-medium">
        You already replied in the Instagram app.
      </span>{" "}
      Sending this too would answer them twice.
    </Notice>
  );
}
