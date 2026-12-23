import { createServer } from 'vite'

// Never inherit the developer's connected .env or use their running workspace.
export async function demoServer(){
  const server=await createServer({
    envDir:false,
    define:{
      'import.meta.env.VITE_SUPABASE_URL':'""',
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':'""',
      'import.meta.env.VITE_DEMO':'"true"',
    },
    server:{host:'127.0.0.1',port:0},
  })
  await server.listen()
  return server
}
