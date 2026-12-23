import { handleTicket } from './handler.ts'

Deno.serve(request=>handleTicket(request,name=>Deno.env.get(name)))
