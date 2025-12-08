import request from 'supertest'
import { app } from '../src/app'
import axios from 'axios'

jest.mock('axios')
const mockedAxios = axios as jest.Mocked<typeof axios>

describe('POST /api/generate', () => {
  const ORIGINAL_ENV = process.env

  beforeEach(() => {
    jest.resetAllMocks()
    process.env = {
      ...ORIGINAL_ENV,
      OPENROUTER_BASE_URL: 'https://openrouter.example/api/v1',
      OPENROUTER_API_KEY: 'demo-api-key',
      OPENROUTER_MODEL: 'openai/gpt-4.1',
    }
  })

  afterAll(() => {
    process.env = ORIGINAL_ENV
  })

  it('returns 400 when prompt is missing', async () => {
    const res = await request(app).post('/api/generate').send({})

    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'prompt is required' })
  })

  it('uses demo mode when no userApiKey is provided', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        choices: [
          {
            message: { content: 'Demo script content' },
          },
        ],
      },
    } as any)

    const res = await request(app)
      .post('/api/generate')
      .send({ prompt: 'Test prompt', lengthMinutes: 5 })

    expect(res.status).toBe(200)
    expect(res.body.script).toBe('Demo script content')
    expect(res.body.mode).toBe('demo')
    expect(res.body.modelUsed).toBe('openai/gpt-4.1')

    // Inspect axios call (cast to any[] so TS stops complaining)
    const call = mockedAxios.post.mock.calls[0] as any[]
    const url = call[0]
    const body = call[1]
    const config = call[2]

    expect(url).toBe('https://openrouter.example/api/v1/chat/completions')
    expect(body.model).toBe('openai/gpt-4.1')
    expect(config.headers.Authorization).toBe('Bearer demo-api-key')
  })

  it('uses custom mode with default custom model when userApiKey is provided but userModel is missing', async () => {
    process.env.OPENROUTER_MODEL = 'openai/gpt-5.1'

    mockedAxios.post.mockResolvedValueOnce({
      data: {
        choices: [
          {
            message: { content: 'Custom script content' },
          },
        ],
      },
    } as any)

    const res = await request(app)
      .post('/api/generate')
      .send({
        prompt: 'Custom prompt',
        lengthMinutes: 2,
        userApiKey: 'user-key-123',
      })

    expect(res.status).toBe(200)
    expect(res.body.script).toBe('Custom script content')
    expect(res.body.mode).toBe('custom')
    expect(res.body.modelUsed).toBe('openai/gpt-5.1')

    const call = mockedAxios.post.mock.calls[0] as any[]
    const url = call[0]
    const body = call[1]
    const config = call[2]

    expect(url).toBe('https://openrouter.example/api/v1/chat/completions')
    expect(body.model).toBe('openai/gpt-5.1')
    expect(config.headers.Authorization).toBe('Bearer user-key-123')
  })

  it('uses the user-provided model when userModel is set', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        choices: [
          {
            message: { content: 'Custom model script content' },
          },
        ],
      },
    } as any)

    const res = await request(app)
      .post('/api/generate')
      .send({
        prompt: 'Custom model prompt',
        lengthMinutes: 4,
        userApiKey: 'user-key-abc',
        userModel: 'meta-llama/llama-3.3-70b-instruct',
      })

    expect(res.status).toBe(200)
    expect(res.body.script).toBe('Custom model script content')
    expect(res.body.mode).toBe('custom')
    expect(res.body.modelUsed).toBe('meta-llama/llama-3.3-70b-instruct')

    const call = mockedAxios.post.mock.calls[0] as any[]
    const url = call[0]
    const body = call[1]
    const config = call[2]

    expect(url).toBe('https://openrouter.example/api/v1/chat/completions')
    expect(body.model).toBe('meta-llama/llama-3.3-70b-instruct')
    expect(config.headers.Authorization).toBe('Bearer user-key-abc')
  })

  it('returns 500 if demo key is missing and no userApiKey is provided', async () => {
    delete process.env.OPENROUTER_API_KEY

    const res = await request(app)
      .post('/api/generate')
      .send({ prompt: 'Test prompt' })

    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'Server not configured for AI' })
    expect(mockedAxios.post).not.toHaveBeenCalled()
  })

  it('returns 500 when OpenRouter call fails', async () => {
    mockedAxios.post.mockRejectedValueOnce(
      new Error('Upstream error from OpenRouter'),
    )

    const res = await request(app)
      .post('/api/generate')
      .send({ prompt: 'Test prompt' })

    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'Failed to generate script' })
  })
})