import { OpenDefaultWorkspace } from "@/components/workspace/open-default-workspace";

/** `/` sends signed-in users to their last (or default) workspace. */
export default function HomePage() {
  return <OpenDefaultWorkspace />;
}
