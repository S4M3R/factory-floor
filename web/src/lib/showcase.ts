import type { Task } from "./live";
import { factorySchema } from "./factory";
import data from "./showcase.json";

// Reviewed export, with fresh public identifiers and only finished MP4s.
export const showcaseTasks: Task[] = data.tasks;
export const showcaseFactories = factorySchema.array().parse(data.factories);
