import request from "supertest";
import { app } from "../src/app";

describe("POST /api/generate", () => {
  it("returns 400 if prompt is missing", async () => {
    const res = await request(app)
      .post("/api/generate")
      .send({}); // no prompt

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
  });
});