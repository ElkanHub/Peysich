/** School-configured test names, in the teacher's words. Its own file because the
 *  page (server) and the sheet (browser) both call it. */
export const plainName = (name: string) => name.replace(/^C\.?A\.?(?=\s|$)/i, "Class work");
