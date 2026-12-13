import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { Api, urlImagen } from '../core/api';
import { Modelo, Proveedor, Repuesto } from '../core/models';
import { Icono } from '../shared/icono';

interface Formulario {
  codigo: string;
  nombre: string;
  marca_id: number | null;
  categoria_id: number | null;
  precio: number | null;
  stock: number;
  stock_minimo: number;
  proveedor_id: number | null;
  modelos: number[];
}

const VACIO: Formulario = {
  codigo: '',
  nombre: '',
  marca_id: null,
  categoria_id: null,
  precio: null,
  stock: 0,
  stock_minimo: 0,
  proveedor_id: null,
  modelos: [],
};

const MAX_IMAGEN = 1024 * 1024; // 1 MB, igual que el backend

@Component({
  selector: 'app-repuestos',
  imports: [FormsModule, DecimalPipe, Icono],
  templateUrl: './repuestos.html',
})
export class Repuestos {
  private readonly api = inject(Api);

  protected readonly lista = signal<Repuesto[]>([]);
  // Catálogo completo (sin filtros) para las tarjetas de resumen
  protected readonly todos = signal<Repuesto[]>([]);
  protected readonly resumen = computed(() => {
    const activos = this.todos().filter((r) => r.activo);
    return {
      activos: activos.length,
      bajoMinimo: activos.filter((r) => r.stock <= r.stock_minimo).length,
      valor: activos.reduce((suma, r) => suma + r.stock * Number(r.precio), 0),
    };
  });
  protected readonly marcas = signal<Modelo[]>([]);
  protected readonly categorias = signal<Modelo[]>([]);
  protected readonly modelos = signal<Modelo[]>([]);
  protected readonly proveedores = signal<Proveedor[]>([]);
  protected readonly urlImagen = urlImagen;
  // Imagen de referencia (RF13): la actual del repuesto, la nueva elegida y si se pidió quitarla
  protected readonly imagenActual = signal<string | null>(null);
  protected readonly imagenNueva = signal<string | null>(null);
  protected quitarImagen = false;
  protected readonly error = signal('');
  protected readonly aviso = signal('');
  protected readonly guardando = signal(false);

  protected texto = '';
  protected editandoId: number | null = null;
  protected formulario: Formulario = { ...VACIO, modelos: [] };
  protected mostrarFormulario = false;
  protected nuevaMarca = '';
  protected nuevaCategoria = '';
  private temporizador?: ReturnType<typeof setTimeout>;

  constructor() {
    this.api.marcas().subscribe((m) => this.marcas.set(m));
    this.api.categorias().subscribe((c) => this.categorias.set(c));
    this.api.modelos().subscribe((m) => this.modelos.set(m));
    this.api.proveedores().subscribe((p) => this.proveedores.set(p));
    this.cargar();
    this.refrescarResumen();
  }

  private refrescarResumen() {
    this.api.listarRepuestos('').subscribe((r) => this.todos.set(r));
  }

  protected buscarConRetraso() {
    clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => this.cargar(), 300);
  }

  protected cargar() {
    this.api.listarRepuestos(this.texto).subscribe({
      next: (r) => this.lista.set(r),
      error: () => this.error.set('No se pudo cargar el catálogo'),
    });
  }

  protected nuevo() {
    this.editandoId = null;
    this.formulario = { ...VACIO, modelos: [] };
    this.reiniciarImagen(null);
    this.limpiarMensajes();
    this.mostrarFormulario = true;
  }

  protected editar(r: Repuesto) {
    this.editandoId = r.id;
    this.formulario = {
      codigo: r.codigo,
      nombre: r.nombre,
      marca_id: r.marca_id,
      categoria_id: r.categoria_id,
      precio: Number(r.precio),
      stock: r.stock,
      stock_minimo: r.stock_minimo,
      proveedor_id: r.proveedor_id,
      modelos: r.modelos.map((m) => m.id),
    };
    this.reiniciarImagen(r.imagen);
    this.limpiarMensajes();
    this.mostrarFormulario = true;
  }

  private reiniciarImagen(actual: string | null) {
    this.imagenActual.set(actual);
    this.imagenNueva.set(null);
    this.quitarImagen = false;
  }

  protected elegirImagen(evento: Event) {
    const archivo = (evento.target as HTMLInputElement).files?.[0];
    if (!archivo) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(archivo.type)) {
      this.error.set('La imagen debe ser PNG, JPG o WEBP');
      return;
    }
    if (archivo.size > MAX_IMAGEN) {
      this.error.set('La imagen supera 1 MB');
      return;
    }
    const lector = new FileReader();
    lector.onload = () => {
      this.imagenNueva.set(String(lector.result));
      this.quitarImagen = false;
      this.error.set('');
    };
    lector.readAsDataURL(archivo);
  }

  protected descartarImagen() {
    this.imagenNueva.set(null);
    this.quitarImagen = !!this.imagenActual();
  }

  // Sube o quita la imagen después de guardar los datos del repuesto
  private guardarImagen(id: number, listo: () => void) {
    const nueva = this.imagenNueva();
    const peticion: Observable<unknown> | null = nueva
      ? this.api.subirImagen(id, nueva)
      : this.quitarImagen
        ? this.api.quitarImagen(id)
        : null;
    if (!peticion) return listo();
    peticion.subscribe({
      next: () => listo(),
      error: (e: { error?: { error?: string } }) => {
        this.error.set(e.error?.error ?? 'El repuesto se guardó, pero no se pudo actualizar la imagen');
        listo();
      },
    });
  }

  protected cancelar() {
    this.mostrarFormulario = false;
  }

  protected tieneModelo(id: number): boolean {
    return this.formulario.modelos.includes(id);
  }

  protected alternarModelo(id: number, marcado: boolean) {
    const sin = this.formulario.modelos.filter((m) => m !== id);
    this.formulario.modelos = marcado ? [...sin, id] : sin;
  }

  protected agregarMarca() {
    const nombre = this.nuevaMarca.trim();
    if (!nombre) return;
    this.api.crearMarca(nombre).subscribe({
      next: (m) => {
        this.marcas.update((l) => [...l, m].sort((a, b) => a.nombre.localeCompare(b.nombre)));
        this.formulario.marca_id = m.id;
        this.nuevaMarca = '';
      },
      error: (e) => this.error.set(e.error?.error ?? 'No se pudo crear la marca'),
    });
  }

  protected agregarCategoria() {
    const nombre = this.nuevaCategoria.trim();
    if (!nombre) return;
    this.api.crearCategoria(nombre).subscribe({
      next: (c) => {
        this.categorias.update((l) => [...l, c].sort((a, b) => a.nombre.localeCompare(b.nombre)));
        this.formulario.categoria_id = c.id;
        this.nuevaCategoria = '';
      },
      error: (e) => this.error.set(e.error?.error ?? 'No se pudo crear la categoría'),
    });
  }

  protected guardar() {
    const f = this.formulario;
    if (!f.codigo.trim() || !f.nombre.trim() || f.precio === null) {
      this.error.set('Código, nombre y precio son obligatorios');
      return;
    }
    this.limpiarMensajes();
    this.guardando.set(true);
    const datos = { ...f, precio: f.precio };
    const peticion =
      this.editandoId === null
        ? this.api.crearRepuesto(datos)
        : this.api.editarRepuesto(this.editandoId, datos);

    peticion.subscribe({
      next: (r) => {
        this.guardarImagen(r.id, () => {
          this.guardando.set(false);
          this.mostrarFormulario = false;
          this.aviso.set(this.editandoId === null ? 'Repuesto creado' : 'Cambios guardados');
          this.cargar();
          this.refrescarResumen();
        });
      },
      error: (e) => {
        this.guardando.set(false);
        this.error.set(e.error?.error ?? 'No se pudo guardar el repuesto');
      },
    });
  }

  protected cambiarEstado(r: Repuesto) {
    this.limpiarMensajes();
    this.api.editarRepuesto(r.id, { activo: !r.activo }).subscribe({
      next: () => {
        this.aviso.set(r.activo ? 'Repuesto dado de baja' : 'Repuesto reactivado');
        this.cargar();
        this.refrescarResumen();
      },
      error: (e) => this.error.set(e.error?.error ?? 'No se pudo cambiar el estado'),
    });
  }

  private limpiarMensajes() {
    this.error.set('');
    this.aviso.set('');
  }
}
