// Whether to draw a picture yet: a long list says no while it is far from the view, and keeps
// its room. Anywhere else the answer is yes.
import { createContext, use } from "react";

export const Near = createContext(true);
export const useNear = () => use(Near);
