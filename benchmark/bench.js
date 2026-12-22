'use strict'

const Fastify = require('fastify')
const { createClient } = require('redis')
const fileStoreFactory = require('session-file-store')
const { isMainThread } = require('node:worker_threads')

const fastifySession = require('..')
const fastifyCookie = require('@fastify/cookie')
const { createAtomicRedisStore } = require('../examples/atomicRedisStore')

function createServer (sessionPlugin, cookiePlugin, storeType, store) {
  let requestCounter = 0

  if (storeType === 'file') {
    const FileStore = fileStoreFactory(sessionPlugin)
    store = new FileStore({})
  }

  const fastify = Fastify()

  fastify.register(cookiePlugin)
  fastify.register(sessionPlugin, {
    secret: 'cNaoPYAwF60HZJzkcNaoPYAwF60HZJzk',
    saveUninitialized: false,
    cookie: { secure: false },
    store
  })

  fastify.get('/', (request, reply) => {
    // modify session every 10 requests
    if (requestCounter % 10 === 0) {
      request.session.userId = requestCounter
    } else {
      request.session.userId = 0
    }

    requestCounter++

    reply.send(200)
  })

  return fastify
}

function testFunction (sessionPlugin, cookiePlugin, storeType, store) {
  const server = createServer(sessionPlugin, cookiePlugin, storeType, store)

  return async function () {
    const { headers } = await server.inject('/')
    const setCookieHeader = headers['set-cookie']

    if (!setCookieHeader) {
      throw new Error('Missing set-cookie header')
    }

    const { sessionId } = server.parseCookie(setCookieHeader)

    // make 25 "requests" with the new session
    await Promise.all(
      new Array(1).fill(0).map(() => server.inject({ path: '/', headers: { cookie: `sessionId=${sessionId}` } }))
    )
  }
}

function redisTest (sessionPlugin, cookiePlugin) {
  let redisClient
  let run

  return {
    // `before` runs once for the warmup and once for the actual test
    async before () {
      if (redisClient) return

      redisClient = createClient()
      await redisClient.connect()
      const store = await createAtomicRedisStore({ client: redisClient })
      run = testFunction(sessionPlugin, cookiePlugin, 'redis', store)
    },
    test: () => run(),
    async after () {
      await redisClient.close()
    }
  }
}

async function main () {
  const { default: cronometro } = await import('cronometro')

  return cronometro(
    {
      memory: testFunction(fastifySession, fastifyCookie),
      file: testFunction(fastifySession, fastifyCookie, 'file'),
      redis: redisTest(fastifySession, fastifyCookie)
    },
    {
      iterations: 25,
      print: { compare: true }
    }
  )
}

if (isMainThread) {
  main().catch(error => console.error(error))
} else {
  module.exports = main
}
