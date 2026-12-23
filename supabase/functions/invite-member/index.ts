import { handleInvitation } from './handler.ts'

Deno.serve(request=>handleInvitation(request,name=>Deno.env.get(name)))
