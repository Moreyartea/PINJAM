import { notFound } from "next/navigation";
import FoundationDemo from "./foundation-demo";

export default function FoundationDevelopmentPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <FoundationDemo />;
}
