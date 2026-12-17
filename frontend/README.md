# Catálogo de películas

Videoteca consulta la API de Express a través del proxy de desarrollo de Vite. El catálogo es público y permite buscar películas y series, abrir sus fichas y consultar las temporadas vinculadas. El **Top 10 de la semana** usa las horas de visualización de la última semana disponible en `view_summary`.

Con Docker y la base ya levantados, inicia el [backend](../backend/README.md) en una terminal. En una segunda terminal, desde la raíz del proyecto, ejecuta:

```powershell
Set-Location .\frontend
npm ci
npm run dev
```

Abre `http://127.0.0.1:5173`. Para el informe, captura el catálogo, una búsqueda, una ficha de serie con temporadas y el **Top 10 de la semana**. En **Administración**, prueba crear, ver, editar y archivar un registro de cada módulo. Cambia **Estado** a **Archivados** para ver los registros retirados y probar **Restaurar**.

Una película puede tener su propia vista previa mediante una URL HTTPS en su formulario. Si el título carece de una imagen propia o esta no carga, el catálogo muestra una fotografía ilustrativa de Pexels. [Bosque](https://www.pexels.com/photo/misty-mountain-forest-in-early-morning-fog-36285980/), [ciudad](https://www.pexels.com/photo/city-skyline-at-night-with-illuminated-buildings-37651146/) y [carretera](https://www.pexels.com/photo/a-city-at-night-18850974/).

El paginador indica cuántas páginas y registros coinciden con la búsqueda y los filtros actuales. Desde la ficha de una película puedes reservarla. Si entras como visitante, Videoteca te pide iniciar sesión y vuelve a la ficha para que confirmes. **Mis reservas** muestra tus reservas y permite cancelarlas.

Configura la [aplicación SPA de Auth0](../backend/AUTH0.md) para iniciar sesión y probar la administración con una cuenta que tenga permisos.

Foto de portada de [Tima Miroshnichenko en Pexels](https://www.pexels.com/photo/empty-seats-of-a-movie-theater-7991112/).
