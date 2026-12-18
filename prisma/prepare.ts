import { closeSync, openSync } from "node:fs";
import { databaseFile } from "./path.ts";

// Ensure the file exists for the SQLite migration engine. Append never truncates.
closeSync(openSync(databaseFile, "a"));
