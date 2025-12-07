import request from "supertest";
import { app } from "../src/app";

describe("POST /api/edit", () => {
  it("returns 400 if script is missing", async () => {
    const res = await request(app)
      .post("/api/edit")
      .send({
        start: 0,
        end: 5,
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 400 for invalid start/end range", async () => {
    const res = await request(app)
      .post("/api/edit")
      .send({
        script: "hello world",
        start: 10,
        end: 3,
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
  });
});